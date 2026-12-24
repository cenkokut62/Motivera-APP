import { TERMS_VERSION } from "@motivera/shared";
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { createPolar, type Polar } from "../polar";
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
    applySubscription: vi.fn(async () => true),
    subscriptionId: vi.fn(async () => "sub_1"),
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
