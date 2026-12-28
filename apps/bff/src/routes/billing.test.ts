import { TERMS_VERSION } from "@motivera/shared";
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { createPolar, type Polar, PolarError } from "../polar";
import type { BillingBackend } from "./billing";

const PLAN = "7b1f6c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const KEY = Buffer.from("polar-test-signing-key-32-bytes!");
const SECRET = `whsec_${KEY.toString("base64")}`;
const NOW = 1_800_000_000_000;

function setup(overrides: Partial<BillingBackend> = {}) {
  const backend: BillingBackend = {
    owner: vi.fn(async () => ({ tenantId: "t1" })),
    plan: vi.fn(async () => ({ monthlyProductId: "pm", yearlyProductId: "py", minSeats: 5 })),
    canStartCheckout: vi.fn(async () => true),
    isBlocked: vi.fn(async () => false),
    paymentHold: vi.fn(async () => null),
    applySubscription: vi.fn(async () => true),
    subscriptionId: vi.fn(async () => "sub_1"),
    staff: vi.fn(async () => 4),
    cardSeats: vi.fn(async () => ({
      subscriptionId: "sub_1",
      interval: "month" as const,
      seats: 10,
      nextSeats: null,
      planMin: 5,
    })),
    checkoutCoupon: vi.fn(async () => null),
    couponUsed: vi.fn(async () => undefined),
    ...overrides,
  };
  const polar = {
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    createCheckout: vi.fn(async () => "https://sandbox.polar.sh/checkout/x"),
    portalUrl: vi.fn(async () => "https://sandbox.polar.sh/portal/x"),
  } as unknown as Polar;
  const app = createApp({
    signup: null,
    auth: null,
    billing: backend,
    polar,
    polarWebhookSecret: SECRET,
    sendMail: null,
    sendSms: null,
    allowedOrigins: ["https://panel.motivera.app"],
    panelUrl: "https://panel.motivera.app",
    now: () => NOW,
  });
  return { app, backend, polar };
}

const checkout = (app: ReturnType<typeof createApp>, body: unknown, token: string | null = "at") =>
  app.request("/v1/tenants/kaya-tekstil/billing/checkout", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

function signed(event: unknown) {
  const body = JSON.stringify(event);
  const id = "msg_1";
  const ts = String(NOW / 1000);
  const sig = createHmac("sha256", KEY).update(`${id}.${ts}.${body}`).digest("base64");
  return {
    method: "POST",
    headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` },
    body,
  };
}

describe("billing checkout", () => {
  it("is for the tenant owner only", async () => {
    expect((await checkout(setup().app, {}, null)).status).toBe(403);
    const { app } = setup({ owner: vi.fn(async () => null) });
    expect(
      (
        await checkout(app, {
          planId: PLAN,
          interval: "month",
          seats: 5,
          billingEmail: "muhasebe@kayatekstil.com.tr",
          acceptTerms: true,
        })
      ).status,
    ).toBe(403);
  });

  it("enforces the package's minimum seats and one live subscription", async () => {
    const low = await checkout(setup().app, {
      planId: PLAN,
      interval: "month",
      seats: 3,
      billingEmail: "muhasebe@kayatekstil.com.tr",
      acceptTerms: true,
    });
    expect(low.status).toBe(400);
    expect(await low.json()).toEqual({ error: "min_seats", minSeats: 5 });
    const { app } = setup({ canStartCheckout: vi.fn(async () => false) });
    expect(
      (
        await checkout(app, {
          planId: PLAN,
          interval: "month",
          seats: 5,
          billingEmail: "muhasebe@kayatekstil.com.tr",
          acceptTerms: true,
        })
      ).status,
    ).toBe(409);
  });

  it("starts no new payment while details are missing or a transfer waits", async () => {
    for (const hold of ["invoice", "transfer_waiting"] as const) {
      const { app, polar } = setup({ paymentHold: vi.fn(async () => hold) });
      const res = await checkout(app, {
        planId: PLAN,
        interval: "month",
        seats: 5,
        billingEmail: "muhasebe@kayatekstil.com.tr",
        acceptTerms: true,
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: hold });
      expect(polar.createCheckout).not.toHaveBeenCalled();
    }
  });

  it("covers at least the people on the payroll", async () => {
    const { app, polar } = setup({ staff: vi.fn(async () => 42) });
    const body = {
      planId: PLAN,
      interval: "month",
      billingEmail: "muhasebe@kayatekstil.com.tr",
      acceptTerms: true,
    };
    const low = await checkout(app, { ...body, seats: 41 });
    expect(low.status).toBe(400);
    expect(await low.json()).toEqual({ error: "min_seats", minSeats: 42 });
    // More than the payroll is fine, and Polar's own form keeps the lower limit.
    expect((await checkout(app, { ...body, seats: 50 })).status).toBe(201);
    expect(polar.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ seats: 50, minSeats: 42 }),
    );
  });

  it("needs the sales contract to be accepted", async () => {
    const { app, polar } = setup();
    const res = await checkout(app, {
      planId: PLAN,
      interval: "month",
      seats: 5,
      billingEmail: "muhasebe@kayatekstil.com.tr",
    });
    expect(res.status).toBe(400);
    expect(polar.createCheckout).not.toHaveBeenCalled();
  });

  it("opens a Polar checkout for the chosen interval and seats", async () => {
    const { app, polar } = setup();
    const res = await checkout(app, {
      planId: PLAN,
      interval: "year",
      seats: 12,
      billingEmail: "muhasebe@kayatekstil.com.tr",
      acceptTerms: true,
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ url: "https://sandbox.polar.sh/checkout/x" });
    expect(polar.createCheckout).toHaveBeenCalledWith({
      productId: "py",
      seats: 12,
      minSeats: 5,
      tenantId: "t1",
      email: "muhasebe@kayatekstil.com.tr",
      successUrl: "https://panel.motivera.app/kaya-tekstil/abonelik?odeme=tamam",
      returnUrl: "https://panel.motivera.app/kaya-tekstil/abonelik",
      embedOrigin: "https://panel.motivera.app",
      ip: undefined,
      discountId: undefined,
    });
  });

  it("carries the firm's coupon and never falls back to the full price", async () => {
    const { app, backend, polar } = setup({ checkoutCoupon: vi.fn(async () => "disc_1") });
    const body = {
      planId: PLAN,
      interval: "month",
      seats: 5,
      billingEmail: "muhasebe@kayatekstil.com.tr",
      acceptTerms: true,
    };
    expect((await checkout(app, body)).status).toBe(201);
    expect(backend.checkoutCoupon).toHaveBeenCalledWith("t1", "month");
    expect(polar.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ discountId: "disc_1" }),
    );
    vi.mocked(polar.createCheckout).mockRejectedValueOnce(new Error("422"));
    const res = await checkout(app, body);
    expect([res.status, await res.json()]).toEqual([502, { error: "polar_coupon" }]);
    expect(polar.createCheckout).toHaveBeenCalledTimes(2);
  });
});

describe("Polar webhook", () => {
  const event = {
    type: "subscription.updated",
    data: {
      id: "sub_1",
      status: "active",
      product_id: "py",
      seats: 12,
      current_period_end: "2027-12-14T00:00:00Z",
      cancel_at_period_end: false,
      modified_at: "2026-12-14T20:00:00Z",
      metadata: { tenant_id: "t1" },
    },
  };

  it("rejects unsigned or tampered deliveries", async () => {
    const { app, backend } = setup();
    const req = signed(event);
    const res = await app.request("/v1/webhooks/polar", {
      ...req,
      body: req.body.replace("12", "99"),
    });
    expect(res.status).toBe(401);
    expect(backend.applySubscription).not.toHaveBeenCalled();
  });

  it("applies subscription events to the tenant", async () => {
    const { app, backend } = setup();
    expect((await app.request("/v1/webhooks/polar", signed(event))).status).toBe(202);
    expect(backend.applySubscription).toHaveBeenCalledWith({
      tenantId: "t1",
      subscriptionId: "sub_1",
      productId: "py",
      seats: 12,
      status: "active",
      currentPeriodEnd: "2027-12-14T00:00:00Z",
      cancelAtPeriodEnd: false,
      nextSeats: null,
      modifiedAt: "2026-12-14T20:00:00Z",
    });
  });

  it("marks the coupon as used once the subscription runs with it", async () => {
    const send = async (data: object, applied = true) => {
      const { app, backend } = setup({ applySubscription: vi.fn(async () => applied) });
      await app.request(
        "/v1/webhooks/polar",
        signed({ ...event, data: { ...event.data, ...data } }),
      );
      return vi.mocked(backend.couponUsed).mock.calls;
    };
    expect(await send({ discount_id: "disc_1" })).toEqual([["t1", "sub_1", "disc_1"]]);
    expect(await send({ discount_id: null })).toEqual([]);
    expect(await send({ discount_id: "disc_1", status: "incomplete" })).toEqual([]);
    expect(await send({ discount_id: "disc_1" }, false)).toEqual([]);
  });

  it("acknowledges other events without acting", async () => {
    const { app, backend } = setup();
    const res = await app.request("/v1/webhooks/polar", signed({ type: "order.paid", data: {} }));
    expect(res.status).toBe(202);
    expect(backend.applySubscription).not.toHaveBeenCalled();
  });
});

describe("createPolar checkout", () => {
  it("opens a Turkish seat-based checkout for the tenant", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ url: "https://c" })));
    const polar = createPolar("tok", "sandbox", fetchFn as unknown as typeof fetch)!;
    await polar.createCheckout({
      productId: "pm",
      seats: 5,
      minSeats: 4,
      tenantId: "t1",
      email: "ayse.kaya@kayatekstil.com.tr",
      successUrl: "https://s",
      returnUrl: "https://r",
      embedOrigin: "https://panel.motivera.app",
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox-api.polar.sh/v1/checkouts/");
    expect(JSON.parse(init.body as string)).toMatchObject({
      products: ["pm"],
      seats: 5,
      min_seats: 4,
      external_customer_id: "t1",
      metadata: { tenant_id: "t1", terms_version: TERMS_VERSION },
      locale: "tr",
      embed_origin: "https://panel.motivera.app",
    });
  });
});

describe("billing portal", () => {
  const portal = (app: ReturnType<typeof createApp>) =>
    app.request("/v1/tenants/kaya-tekstil/billing/portal", {
      method: "POST",
      headers: { authorization: "Bearer at" },
    });

  it("opens the portal of the tenant's own subscription", async () => {
    const { app, polar } = setup();
    expect(await (await portal(app)).json()).toEqual({ url: "https://sandbox.polar.sh/portal/x" });
    expect(polar.portalUrl).toHaveBeenCalledWith(
      "sub_1",
      "https://panel.motivera.app/kaya-tekstil/abonelik",
    );
  });

  it("answers 404 without a stored subscription", async () => {
    const { app } = setup({ subscriptionId: vi.fn(async () => null) });
    expect((await portal(app)).status).toBe(404);
  });

  it("opens the session for the subscription's customer and its owner member", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ customer_id: "cus_9" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: "mem_1" }] })))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ customer_portal_url: "https://p.test/portal?token=t" })),
      );
    const polar = createPolar("tok", "sandbox", fetchFn as unknown as typeof fetch)!;
    expect(await polar.portalUrl("sub_1", "https://r")).toBe(
      "https://p.test/portal?token=t&locale=tr",
    );
    expect(fetchFn.mock.calls[0]![0]).toBe("https://sandbox-api.polar.sh/v1/subscriptions/sub_1");
    expect(fetchFn.mock.calls[1]![0]).toBe(
      "https://sandbox-api.polar.sh/v1/customers/cus_9/members?role=owner&limit=1",
    );
    expect(JSON.parse(fetchFn.mock.calls[2]![1].body as string)).toEqual({
      customer_id: "cus_9",
      member_id: "mem_1",
      return_url: "https://r",
    });
  });

  it("reports validation fields without echoing input", async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            detail: [
              { loc: ["body", "customer_id"], msg: "Customer does not exist.", input: "x@y" },
            ],
          }),
          { status: 422 },
        ),
    );
    const polar = createPolar("tok", "sandbox", fetchFn as unknown as typeof fetch)!;
    await expect(polar.portalUrl("sub_1", "https://r")).rejects.toThrow(
      "polar GET subscriptions: 422 (body.customer_id: Customer does not exist.)",
    );
  });
});

describe("billing seats", () => {
  const sub = {
    id: "sub_1",
    status: "active",
    product_id: "pm",
    seats: 10,
    pending_update: { seats: 6 },
  };
  function seats(overrides: Partial<BillingBackend> = {}, updateSeats = vi.fn(async () => sub)) {
    const s = setup(overrides);
    Object.assign(s.polar, {
      updateSeats,
      seatPrice: vi.fn(async () => ({ unitPrice: 9900, periodStart: "a", periodEnd: "b" })),
    });
    const post = (body: unknown) =>
      s.app.request("/v1/tenants/kaya-tekstil/billing/seats", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer at" },
        body: JSON.stringify(body),
      });
    return { ...s, post, updateSeats };
  }

  it("adds now, on the next monthly invoice or at once for a year", async () => {
    const monthly = seats();
    expect((await monthly.post({ from: 10, seats: 12 })).status).toBe(200);
    expect(monthly.updateSeats).toHaveBeenCalledWith("sub_1", 12, "prorate");
    const yearly = seats({
      cardSeats: vi.fn(async () => ({
        subscriptionId: "sub_1",
        interval: "year" as const,
        seats: 10,
        nextSeats: null,
        planMin: 5,
      })),
    });
    await yearly.post({ from: 10, seats: 12 });
    expect(yearly.updateSeats).toHaveBeenCalledWith("sub_1", 12, "invoice");
  });

  it("lowers from the next renewal, never below the staff", async () => {
    const { post, updateSeats, backend } = seats({ staff: vi.fn(async () => 6) });
    const low = await post({ from: 10, seats: 5 });
    expect(low.status).toBe(400);
    expect(await low.json()).toEqual({ error: "min_seats", minSeats: 6 });
    expect(updateSeats).not.toHaveBeenCalled();
    await post({ from: 10, seats: 6 });
    expect(updateSeats).toHaveBeenCalledWith("sub_1", 6, "next_period");
    expect(backend.applySubscription).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", seats: 10, nextSeats: 6 }),
    );
    await post({ from: 10, seats: 10 });
    expect(updateSeats).toHaveBeenLastCalledWith("sub_1", 10, "keep");
  });

  it("refuses an old screen, an ending subscription and a stranger", async () => {
    expect((await seats().post({ from: 9, seats: 12 })).status).toBe(409);
    expect(
      (await seats({ cardSeats: vi.fn(async () => null) }).post({ from: 10, seats: 12 })).status,
    ).toBe(409);
    const stranger = seats({ owner: vi.fn(async () => null) });
    expect((await stranger.post({ from: 10, seats: 12 })).status).toBe(403);
    expect(stranger.updateSeats).not.toHaveBeenCalled();
  });

  it("tells a refused card from an unknown result", async () => {
    const answer = async (err: Error) =>
      (
        await seats(
          {},
          vi.fn(async () => Promise.reject(err)),
        ).post({ from: 10, seats: 12 })
      ).json();
    expect(await answer(new PolarError("402", 402))).toEqual({ error: "polar" });
    expect(await answer(new Error("timeout"))).toEqual({ error: "polar_unknown" });
  });

  it("tells what a seat costs and the smallest count", async () => {
    const { app } = seats({ staff: vi.fn(async () => 8) });
    const res = await app.request("/v1/tenants/kaya-tekstil/billing/seats", {
      headers: { authorization: "Bearer at" },
    });
    expect(await res.json()).toMatchObject({ unitPrice: 9900, seats: 10, staff: 8, minSeats: 8 });
  });
});
