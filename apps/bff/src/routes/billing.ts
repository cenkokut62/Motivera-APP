import { checkoutSchema, seatsSchema, tenantSlugSchema } from "@motivera/shared";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import { type Polar, PolarError, type PolarSubscriptionData, growth } from "../polar";
import { verifyWebhook } from "../webhook-signature";

export interface PolarSubscription {
  tenantId: string;
  subscriptionId: string;
  productId: string;
  seats: number | null;
  /** The smaller count that starts with the next renewal. */
  nextSeats: number | null;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  modifiedAt: string;
}

export interface BillingBackend {
  /** The tenant when the bearer is its owner (billing is the owner's, doc §14.3). */
  owner(accessToken: string, slug: string): Promise<{ tenantId: string } | null>;
  /** An active package's Polar product ids. */
  plan(
    id: string,
  ): Promise<{ monthlyProductId: string; yearlyProductId: string; minSeats: number } | null>;
  /** People on the payroll: a subscription covers at least these. */
  staff(tenantId: string): Promise<number>;
  /** The running card subscription when its seat count can change; null while it ends or waits for a payment. */
  cardSeats(tenantId: string): Promise<{
    subscriptionId: string;
    interval: "month" | "year";
    seats: number;
    nextSeats: number | null;
    planMin: number;
  } | null>;
  /** False when the event was older than what is stored. */
  applySubscription(s: PolarSubscription): Promise<boolean>;
  /** False when the tenant already has a live subscription. */
  canStartCheckout(tenantId: string): Promise<boolean>;
  /** Under an HQ security block: the firm stays locked, so it must not pay for nothing. */
  isBlocked(tenantId: string): Promise<boolean>;
  /** The tenant's stored Polar subscription id, if any. */
  subscriptionId(tenantId: string): Promise<string | null>;
  /** Why a new payment must not start: invoice details are not complete, or a transfer is being checked. */
  paymentHold(tenantId: string): Promise<"invoice" | "transfer_waiting" | null>;
  /** The Polar discount of the firm's coupon for this payment period, if it has one. */
  checkoutCoupon(tenantId: string, interval: "month" | "year"): Promise<string | null>;
  /** The subscription started with this discount: the firm's coupon is in use from now on. */
  couponUsed(tenantId: string, subscriptionId: string, discountId: string): Promise<void>;
}

/**
 * Owner billing (bearer: panel session): POST /v1/tenants/:slug/billing/checkout and /portal; GET /billing/seats tells
 * what a seat costs, POST changes how many are paid for.
 */
export function billingRoutes(
  backend: BillingBackend | null,
  polar: Polar | null,
  panelUrl: string,
) {
  const app = new Hono();

  async function ownerOf(slugParam: string, auth: string | undefined) {
    const slug = tenantSlugSchema.safeParse(slugParam);
    const token = auth?.match(/^Bearer (.+)$/)?.[1];
    if (!slug.success || !token) return null;
    const owner = await backend!.owner(token, slug.data);
    return owner && { ...owner, slug: slug.data };
  }

  app.post("/:slug/billing/checkout", async (c) => {
    if (!backend || !polar) return c.json({ error: "unavailable" }, 503);
    const owner = await ownerOf(c.req.param("slug"), c.req.header("authorization"));
    if (!owner) return c.json({ error: "forbidden" }, 403);
    const parsed = checkoutSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation" }, 400);
    const { planId, interval, seats, billingEmail } = parsed.data;
    const plan = await backend.plan(planId);
    if (!plan) return c.json({ error: "not_found" }, 404);
    const minSeats = Math.max(plan.minSeats, await backend.staff(owner.tenantId));
    if (seats < minSeats) return c.json({ error: "min_seats", minSeats }, 400);
    if (await backend.isBlocked(owner.tenantId)) return c.json({ error: "blocked" }, 403);
    if (!(await backend.canStartCheckout(owner.tenantId)))
      return c.json({ error: "subscribed" }, 409);
    // New payments only: renewals, the portal and seat changes are never held back.
    const hold = await backend.paymentHold(owner.tenantId);
    if (hold) return c.json({ error: hold }, 409);
    const page = `${panelUrl}/${owner.slug}/abonelik`;
    const ip = clientIp((n) => c.req.header(n));
    // shortcut: a checkout already open (24 h) keeps the coupon it had, also when HQ takes it away meanwhile.
    const discountId = await backend.checkoutCoupon(owner.tenantId, interval);
    try {
      const url = await polar.createCheckout({
        productId: interval === "month" ? plan.monthlyProductId : plan.yearlyProductId,
        seats,
        minSeats,
        tenantId: owner.tenantId,
        email: billingEmail,
        successUrl: `${page}?odeme=tamam`,
        returnUrl: page,
        embedOrigin: new URL(panelUrl).origin,
        ip: ip === "unknown" ? undefined : ip,
        discountId: discountId ?? undefined,
      });
      return c.json({ url }, 201);
    } catch (err) {
      console.error("billing: checkout failed", (err as Error).message);
      // Never the full price in silence to a firm that was promised a discount.
      return c.json({ error: discountId ? "polar_coupon" : "polar" }, 502);
    }
  });

  app.post("/:slug/billing/portal", async (c) => {
    if (!backend || !polar) return c.json({ error: "unavailable" }, 503);
    const owner = await ownerOf(c.req.param("slug"), c.req.header("authorization"));
    if (!owner) return c.json({ error: "forbidden" }, 403);
    const subscriptionId = await backend.subscriptionId(owner.tenantId);
    if (!subscriptionId) return c.json({ error: "no_subscription" }, 404);
    try {
      return c.json({
        url: await polar.portalUrl(subscriptionId, `${panelUrl}/${owner.slug}/abonelik`),
      });
    } catch (err) {
      console.error("billing: portal failed", (err as Error).message);
      return c.json({ error: "polar" }, 502);
    }
  });

  app.get("/:slug/billing/seats", async (c) => {
    if (!backend || !polar) return c.json({ error: "unavailable" }, 503);
    const owner = await ownerOf(c.req.param("slug"), c.req.header("authorization"));
    if (!owner) return c.json({ error: "forbidden" }, 403);
    const [sub, staff] = await Promise.all([
      backend.cardSeats(owner.tenantId),
      backend.staff(owner.tenantId),
    ]);
    if (!sub) return c.json({ error: "no_subscription" }, 409);
    try {
      return c.json({
        ...(await polar.seatPrice(sub.subscriptionId)),
        interval: sub.interval,
        seats: sub.seats,
        nextSeats: sub.nextSeats,
        staff,
        minSeats: Math.max(sub.planMin, staff),
      });
    } catch (err) {
      console.error("billing: seat price failed", (err as Error).message);
      return c.json({ error: "polar" }, 502);
    }
  });

  app.post("/:slug/billing/seats", async (c) => {
    if (!backend || !polar) return c.json({ error: "unavailable" }, 503);
    const owner = await ownerOf(c.req.param("slug"), c.req.header("authorization"));
    if (!owner) return c.json({ error: "forbidden" }, 403);
    const parsed = seatsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation" }, 400);
    const { seats, from } = parsed.data;
    const [sub, staff] = await Promise.all([
      backend.cardSeats(owner.tenantId),
      backend.staff(owner.tenantId),
    ]);
    // from: the count the owner saw, so a price shown for two more people never buys five.
    if (!sub || sub.seats !== from) return c.json({ error: "changed" }, 409);
    const minSeats = Math.max(sub.planMin, staff);
    if (seats < minSeats) return c.json({ error: "min_seats", minSeats }, 400);
    const change =
      seats > sub.seats ? growth(sub.interval) : seats < sub.seats ? "next_period" : "keep";
    let row;
    try {
      row = subscriptionOf(
        owner.tenantId,
        await polar.updateSeats(sub.subscriptionId, seats, change),
      );
    } catch (err) {
      console.error("billing: seats failed", (err as Error).message);
      // Only a 4xx says that nothing changed; after a lost answer or a 5xx Polar may have done it.
      const sure = err instanceof PolarError && err.status < 500;
      return c.json({ error: sure ? "polar" : "polar_unknown" }, 502);
    }
    // The webhook brings the same; the page must show it right away.
    if (row)
      await backend
        .applySubscription(row)
        .catch((err: Error) => console.error("billing: seats not stored yet", err.message));
    return c.json({ ok: true });
  });

  return app;
}

type PolarEvent = { type?: string; data?: PolarSubscriptionData };

/** The row a tenant's subscription becomes; null when Polar's object lacks what we need. */
export function subscriptionOf(
  tenantId: string | undefined,
  d: PolarSubscriptionData,
): PolarSubscription | null {
  if (!tenantId || !d.id || !d.status || !d.product_id) return null;
  return {
    tenantId,
    subscriptionId: d.id,
    productId: d.product_id,
    seats: d.seats ?? null,
    nextSeats: d.pending_update?.seats ?? null,
    status: d.status,
    currentPeriodEnd: d.current_period_end ?? null,
    cancelAtPeriodEnd: d.cancel_at_period_end ?? false,
    modifiedAt: d.modified_at ?? d.created_at ?? new Date().toISOString(),
  };
}

/** POST /v1/webhooks/polar: signed (Standard Webhooks). Subscription events update the tenant. */
export function polarWebhookRoutes(
  secret: string | undefined,
  backend: BillingBackend | null,
  now?: () => number,
) {
  const app = new Hono();

  app.post("/", async (c) => {
    if (!secret || !backend) return c.json({ error: "unavailable" }, 503);
    const body = await c.req.text();
    const ok = verifyWebhook(
      secret,
      {
        id: c.req.header("webhook-id"),
        timestamp: c.req.header("webhook-timestamp"),
        signature: c.req.header("webhook-signature"),
      },
      body,
      now ? Math.floor(now() / 1000) : undefined,
    );
    if (!ok) return c.json({ error: "invalid_signature" }, 401);

    const event = JSON.parse(body) as PolarEvent;
    const d = event.data;
    if (!event.type?.startsWith("subscription.") || !d) return c.body(null, 202);
    const tenantId =
      (d.metadata?.tenant_id as string | undefined) ?? d.customer?.external_id ?? undefined;
    const subscription = subscriptionOf(tenantId, d);
    if (!subscription) {
      console.warn("polar webhook: subscription without tenant", event.type);
      return c.body(null, 202);
    }
    const applied = await backend.applySubscription(subscription);
    if (applied && d.discount_id && ["active", "trialing"].includes(subscription.status))
      await backend.couponUsed(subscription.tenantId, subscription.subscriptionId, d.discount_id);
    return c.body(null, 202);
  });

  return app;
}
