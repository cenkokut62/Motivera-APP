import { type CouponInput, couponSchema } from "@motivera/shared";
import { Hono } from "hono";
import { type Polar, PolarError } from "../polar";
import { type BillingBackend, subscriptionOf } from "./billing";
import type { HqPermissionCheck } from "./hq-sms";

export interface HqBillingBackend {
  /** Card subscriptions of a firm: every id it had and where the current one stands. */
  card(tenantId: string): Promise<{
    ids: string[];
    currentId: string | null;
    status: string | null;
    canceling: boolean;
  }>;
  /** Writes who did it and why to the firm's timeline, as the caller. */
  logEnd(accessToken: string, tenantId: string, end: boolean, reason: string): Promise<void>;
  /** Stores a coupon Polar already has, as the caller; "duplicate" when the name is taken. */
  createCoupon(
    accessToken: string,
    coupon: CouponInput,
    discountId: string,
  ): Promise<{ id: string } | { error: "duplicate" }>;
  /** True when a coupon has this name. */
  couponNameTaken(accessToken: string, name: string): Promise<boolean>;
  /** The Polar discount of a coupon the firm may get; null when archived or not for its payment period. */
  couponDiscount(tenantId: string, couponId: string): Promise<string | null>;
  /** Gives the coupon or takes it away (null), as the caller; subscriptionId: the one changed in Polar. */
  setCoupon(
    accessToken: string,
    tenantId: string,
    couponId: string | null,
    reason: string,
    subscriptionId: string | null,
  ): Promise<void>;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A firm's card subscription for HQ (bearer: an HQ session). GET /v1/hq/tenants/:id/card reads its payments live
 * from Polar (GET /v1/hq/payments/card/export?month=yyyy-mm for the accounting file); POST /v1/hq/tenants/:id/card/end { end, reason } ends it after the paid period or takes that back.
 * POST /v1/hq/coupons defines a discount coupon; POST /v1/hq/tenants/:id/coupon { couponId, reason } gives it to a firm
 * or takes it away (null). A running card subscription gets it in Polar first.
 */
export function hqBillingRoutes(
  backend: HqBillingBackend | null,
  billing: Pick<BillingBackend, "applySubscription"> | null,
  polar: Polar | null,
  can: HqPermissionCheck | null,
) {
  const app = new Hono();

  /** The bearer when it holds every key. */
  async function allowed(auth: string | undefined, keys: string[]) {
    const token = auth?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return null;
    const held = await Promise.all(keys.map((k) => can!(token, k)));
    return held.every(Boolean) ? token : null;
  }
  const failure = (what: string, err: unknown) => {
    console.error(`hq billing: ${what} failed`, (err as Error).message);
    const scope = err instanceof PolarError && (err.status === 401 || err.status === 403);
    if (scope) return { error: "polar_scope" };
    // Only a 4xx says that nothing changed; after a lost answer or a 5xx Polar may have done it.
    return { error: err instanceof PolarError && err.status < 500 ? "polar" : "polar_unknown" };
  };

  // Every firm's newest card payments, by subscription id only; the panel names the firms from its own database.
  app.get("/payments/card", async (c) => {
    if (!polar || !can) return c.json({ error: "unavailable" }, 503);
    if (!(await allowed(c.req.header("authorization"), ["hq.billing.manage", "hq.tenants.view"])))
      return c.json({ error: "forbidden" }, 403);
    try {
      return c.json({ orders: await polar.recentOrders() });
    } catch (err) {
      return c.json(failure("list", err), 502);
    }
  });

  // One Istanbul month (UTC+3) of card sales and refunds for the accounting file.
  app.get("/payments/card/export", async (c) => {
    if (!polar || !can) return c.json({ error: "unavailable" }, 503);
    if (
      !(await allowed(c.req.header("authorization"), ["hq.accounting.export", "hq.tenants.view"]))
    )
      return c.json({ error: "forbidden" }, 403);
    const month = c.req.query("month") ?? "";
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return c.json({ error: "validation" }, 400);
    const [y, m] = month.split("-").map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    try {
      return c.json(await polar.period(`${month}-01T00:00:00+03:00`, `${next}-01T00:00:00+03:00`));
    } catch (err) {
      return c.json(failure("export", err), 502);
    }
  });

  app.get("/tenants/:id/card", async (c) => {
    if (!backend || !polar || !can) return c.json({ error: "unavailable" }, 503);
    if (!(await allowed(c.req.header("authorization"), ["hq.tenants.view"])))
      return c.json({ error: "forbidden" }, 403);
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "validation" }, 400);
    const card = await backend.card(id);
    try {
      return c.json(await polar.cardBilling(card.ids, card.currentId));
    } catch (err) {
      return c.json(failure("read", err), 502);
    }
  });

  app.post("/tenants/:id/card/end", async (c) => {
    if (!backend || !billing || !polar || !can) return c.json({ error: "unavailable" }, 503);
    // Both, as the timeline entry asks for both: nothing changes in Polar that could not be noted.
    const token = await allowed(c.req.header("authorization"), [
      "hq.billing.manage",
      "hq.tenants.view",
    ]);
    if (!token) return c.json({ error: "forbidden" }, 403);
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => null)) as {
      end?: unknown;
      reason?: unknown;
    } | null;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (
      !UUID.test(id) ||
      typeof body?.end !== "boolean" ||
      reason.length < 3 ||
      reason.length > 300
    )
      return c.json({ error: "validation" }, 400);

    const card = await backend.card(id);
    if (
      !card.currentId ||
      !["active", "trialing"].includes(card.status ?? "") ||
      card.canceling === body.end
    )
      return c.json({ error: "changed" }, 409);
    let row;
    try {
      row = subscriptionOf(id, await polar.setCancelAtPeriodEnd(card.currentId, body.end));
    } catch (err) {
      return c.json(failure("end", err), 502);
    }
    try {
      // The webhook brings the same; the page must show it right away.
      if (row) await billing.applySubscription(row);
      await backend.logEnd(token, id, body.end, reason);
    } catch (err) {
      console.error("hq billing: done in Polar, not noted", (err as Error).message);
      return c.json({ error: "not_logged" }, 500);
    }
    return c.json({ ok: true });
  });

  app.post("/coupons", async (c) => {
    if (!backend || !polar || !can) return c.json({ error: "unavailable" }, 503);
    const token = await allowed(c.req.header("authorization"), ["hq.plans.manage"]);
    if (!token) return c.json({ error: "forbidden" }, 403);
    const parsed = couponSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation" }, 400);
    if (await backend.couponNameTaken(token, parsed.data.name))
      return c.json({ error: "duplicate" }, 409);
    let discountId;
    try {
      discountId = await polar.createDiscount(parsed.data);
    } catch (err) {
      return c.json(failure("coupon", err), 502);
    }
    // shortcut: when this fails the discount stays in Polar, used by nobody (it has no code); delete it by hand.
    const row = await backend.createCoupon(token, parsed.data, discountId);
    return "error" in row ? c.json(row, 409) : c.json(row, 201);
  });

  app.post("/tenants/:id/coupon", async (c) => {
    if (!backend || !polar || !can) return c.json({ error: "unavailable" }, 503);
    const token = await allowed(c.req.header("authorization"), [
      "hq.billing.manage",
      "hq.tenants.view",
    ]);
    if (!token) return c.json({ error: "forbidden" }, 403);
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => null)) as {
      couponId?: unknown;
      reason?: unknown;
    } | null;
    const couponId = body?.couponId;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (
      !UUID.test(id) ||
      !(couponId === null || (typeof couponId === "string" && UUID.test(couponId))) ||
      reason.length < 3 ||
      reason.length > 300
    )
      return c.json({ error: "validation" }, 400);

    const card = await backend.card(id);
    const live = ["active", "trialing", "past_due"].includes(card.status ?? "");
    // An open payment keeps its amount and an ending subscription has no next one: a coupon would do nothing.
    if (live && (card.status === "past_due" || card.canceling))
      return c.json({ error: "changed" }, 409);
    const discountId = couponId && (await backend.couponDiscount(id, couponId));
    if (couponId && !discountId) return c.json({ error: "coupon_unfit" }, 409);
    const subscriptionId = live ? card.currentId : null;
    if (subscriptionId) {
      try {
        await polar.setDiscount(subscriptionId, discountId);
      } catch (err) {
        return c.json(failure("discount", err), 502);
      }
    }
    try {
      await backend.setCoupon(token, id, couponId, reason, subscriptionId);
    } catch (err) {
      console.error("hq billing: coupon not saved", (err as Error).message);
      // Doing it again sets the same discount in Polar, so a retry is safe, and needed.
      return c.json({ error: subscriptionId ? "coupon_half" : "coupon_failed" }, 500);
    }
    return c.json({ ok: true });
  });

  return app;
}
