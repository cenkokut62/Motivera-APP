import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { createPolar } from "../polar";
import type { HqBillingBackend } from "./hq-billing";

const ID = "00000000-0000-4000-a000-000000000001";
const sub = {
  id: "s2",
  status: "active",
  product_id: "pm",
  seats: 12,
  current_period_end: "2027-01-20T00:00:00Z",
  cancel_at_period_end: true,
  modified_at: "2026-12-24T10:00:00Z",
};
const order = {
  id: "o1",
  created_at: "2026-12-20T10:00:00Z",
  status: "paid",
  billing_reason: "subscription_cycle",
  total_amount: 541800,
  refunded_amount: 0,
  refunded_tax_amount: 0,
  invoice_number: "MOT-1",
  subscription_id: "s2",
  customer: { email: "yetkili@example.com", name: "Selin Aydın" },
};
type Answers = Record<string, { status?: number; body: unknown }>;

function setup(
  answers: Answers,
  overrides: Partial<HqBillingBackend> = {},
  keys = ["hq.tenants.view", "hq.billing.manage"],
) {
  const calls: [string, string, unknown][] = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.polar.sh", "");
    calls.push([init.method!, path, init.body && JSON.parse(init.body as string)]);
    const a = answers[`${init.method} ${path.split(/[/?]/)[2]}`]!;
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  });
  const backend: HqBillingBackend = {
    card: vi.fn(async () => ({
      ids: ["s2", "s1"],
      currentId: "s2",
      status: "active",
      canceling: false,
    })),
    logEnd: vi.fn(async () => undefined),
    couponNameTaken: vi.fn(async () => false),
    createCoupon: vi.fn(async () => ({ id: "c1" })),
    couponDiscount: vi.fn(async () => "disc_1"),
    setCoupon: vi.fn(async () => undefined),
    ...overrides,
  };
  const applySubscription = vi.fn(async () => true);
  const app = createApp({
    signup: null,
    auth: null,
    hqBilling: backend,
    billing: { applySubscription } as never,
    hqPermission: async (token, key) => token === "at" && keys.includes(key),
    polar: createPolar("tok", undefined, fetchFn as unknown as typeof fetch),
    sendMail: null,
    sendSms: null,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  const read = (token = "at", id = ID) =>
    app.request(`/v1/hq/tenants/${id}/card`, { headers: { authorization: `Bearer ${token}` } });
  const post = (path: string, body: unknown) =>
    app.request(`/v1/hq/${path}`, {
      method: "POST",
      headers: { authorization: "Bearer at", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const end = (body: unknown) => post(`tenants/${ID}/card/end`, body);
  return { post, app, backend, calls, applySubscription, read, end };
}

describe("HQ reads a firm's card payments", () => {
  it("lists the payments of every subscription without customer data", async () => {
    const { read, calls } = setup({
      "GET orders": { body: { items: [order, { ...order, id: "d", status: "draft" }] } },
      "GET subscriptions": { body: { ...sub, cancel_at_period_end: false } },
    });
    const res = await read();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      orders: [
        {
          id: "o1",
          at: "2026-12-20T10:00:00Z",
          status: "paid",
          reason: "subscription_cycle",
          amount: 541800,
          refunded: 0,
          invoice: "MOT-1",
          retryAt: null,
        },
      ],
      declined: null,
      leaving: null,
    });
    expect(calls[0]![1]).toContain("subscription_id=s2&subscription_id=s1");
  });

  it("counts the refunded tax, so a full refund equals the payment", async () => {
    const { read } = setup({
      "GET orders": {
        body: {
          items: [
            { ...order, status: "refunded", refunded_amount: 451500, refunded_tax_amount: 90300 },
          ],
        },
      },
      "GET subscriptions": { body: sub },
    });
    expect(await (await read()).json()).toMatchObject({
      orders: [{ amount: 541800, refunded: 541800 }],
    });
  });

  it("tells why the card failed and why the firm leaves", async () => {
    const { read } = setup({
      "GET orders": {
        body: {
          items: [{ ...order, status: "pending", next_payment_attempt_at: "2026-12-27T10:00:00Z" }],
        },
      },
      "GET subscriptions": {
        body: {
          ...sub,
          customer_cancellation_reason: "too_expensive",
          customer_cancellation_comment: null,
        },
      },
      "GET payments": { body: { items: [{ decline_reason: "insufficient_funds" }] } },
    });
    expect(await (await read()).json()).toMatchObject({
      orders: [{ status: "pending", retryAt: "2026-12-27T10:00:00Z" }],
      declined: "insufficient_funds",
      leaving: { reason: "too_expensive", comment: null },
    });
  });

  it("still lists the payments when the key may not read the failure", async () => {
    const { read } = setup({
      "GET orders": { body: { items: [{ ...order, status: "pending" }] } },
      "GET subscriptions": {
        body: { ...sub, status: "past_due", cancel_at_period_end: false },
      },
      "GET payments": { status: 403, body: {} },
    });
    expect(await (await read()).json()).toMatchObject({
      orders: [{ id: "o1" }],
      declined: "unknown",
    });
  });

  it("asks Polar nothing for a firm that never paid by card", async () => {
    const { read, calls } = setup(
      {},
      { card: async () => ({ ids: [], currentId: null, status: null, canceling: false }) },
    );
    expect(await (await read()).json()).toEqual({ orders: [], declined: null, leaving: null });
    expect(calls).toEqual([]);
  });

  it("refuses strangers and names a missing scope of the key", async () => {
    const { read } = setup({
      "GET orders": { status: 403, body: {} },
      "GET subscriptions": { body: sub },
    });
    expect((await read("other")).status).toBe(403);
    expect((await read("at", "x")).status).toBe(400);
    const res = await read();
    expect([res.status, await res.json()]).toEqual([502, { error: "polar_scope" }]);
  });
});

describe("HQ lists the card payments of all firms", () => {
  it("returns them by subscription id without customer data, only with both keys", async () => {
    const answers = {
      "GET orders": { body: { items: [order, { ...order, subscription_id: null }] } },
    };
    const headers = { authorization: "Bearer at" };
    const res = await setup(answers).app.request("/v1/hq/payments/card", { headers });
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(JSON.parse(body).orders).toHaveLength(1);
    expect(body).toContain('"subscriptionId":"s2"');
    expect(body).not.toContain("example.com");
    const some = setup(answers, {}, ["hq.tenants.view"]);
    expect((await some.app.request("/v1/hq/payments/card", { headers })).status).toBe(403);
    expect(some.calls).toHaveLength(0);
  });
});

describe("HQ takes a month of card sales for the accountant", () => {
  const headers = { authorization: "Bearer at" };
  const url = "/v1/hq/payments/card/export?month=2026-12";
  const sold = {
    ...order,
    created_at: "2026-12-05T10:00:00Z",
    status: "paid",
    currency: "try",
    net_amount: 1000,
    tax_amount: 200,
    total_amount: 1200,
  };

  it("reads past one page and keeps the Istanbul month", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ ...sold, id: `o${i}` }));
    let page = 0;
    const { app, calls } = setup(
      {
        "GET orders": {
          get body() {
            return { items: ++page === 1 ? full : [{ ...sold, id: "last" }] };
          },
        },
        "GET refunds": { body: { items: [] } },
      },
      {},
      ["hq.accounting.export", "hq.tenants.view"],
    );
    const res = await app.request(url, { headers });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { orders: unknown[] }).orders).toHaveLength(101);
    expect(calls[0]![1]).toContain("created_after=2026-12-01T00%3A00%3A00%2B03%3A00");
    expect(calls[0]![1]).toContain("created_before=2027-01-01");
  });

  it("fetches the sale of an earlier month that was refunded in this one", async () => {
    const refund = {
      created_at: "2026-12-10T10:00:00Z",
      status: "succeeded",
      amount: 100,
      tax_amount: 20,
      currency: "try",
      order_id: "old",
      subscription_id: "s2",
    };
    let asked = 0;
    const { app } = setup(
      {
        "GET orders": {
          get body() {
            // The first call lists the month, the second reads the one older order.
            return ++asked === 1 ? { items: [] } : { ...sold, id: "old" };
          },
        },
        "GET refunds": { body: { items: [refund] } },
      },
      {},
      ["hq.accounting.export", "hq.tenants.view"],
    );
    const body = (await (await app.request(url, { headers })).json()) as { earlier: unknown[] };
    expect(body.earlier).toMatchObject([{ id: "old" }]);
  });

  it("gives no part of a file when Polar fails, and needs the key", async () => {
    const down = setup({ "GET orders": { status: 500, body: {} } }, {}, [
      "hq.accounting.export",
      "hq.tenants.view",
    ]);
    expect((await down.app.request(url, { headers })).status).toBe(502);
    const none = setup({}, {}, ["hq.tenants.view"]);
    expect((await none.app.request(url, { headers })).status).toBe(403);
  });
});

describe("HQ ends a card subscription after the paid period", () => {
  const answers = { "PATCH subscriptions": { body: sub } };

  it("changes Polar, then the firm's row, then notes who and why", async () => {
    const { end, calls, applySubscription, backend } = setup(answers);
    expect((await end({ end: true, reason: " Firma istedi " })).status).toBe(200);
    expect(calls).toEqual([["PATCH", "/v1/subscriptions/s2", { cancel_at_period_end: true }]]);
    expect(applySubscription).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: ID, subscriptionId: "s2", cancelAtPeriodEnd: true }),
    );
    expect(backend.logEnd).toHaveBeenCalledWith("at", ID, true, "Firma istedi");
  });

  it("touches nothing without the key, a reason or a change to make", async () => {
    const viewer = setup(answers, {}, ["hq.tenants.view"]);
    expect((await viewer.end({ end: true, reason: "Firma istedi" })).status).toBe(403);
    const { end, calls } = setup(answers);
    expect((await end({ end: true, reason: " x " })).status).toBe(400);
    expect((await end({ end: "true", reason: "Firma istedi" })).status).toBe(400);
    expect((await end({ end: false, reason: "Firma istedi" })).status).toBe(409);
    expect([...viewer.calls, ...calls]).toEqual([]);
  });

  it("says when Polar refused and when only the note is missing", async () => {
    const refused = setup({ "PATCH subscriptions": { status: 422, body: {} } });
    const no = await refused.end({ end: true, reason: "Firma istedi" });
    expect([no.status, await no.json()]).toEqual([502, { error: "polar" }]);
    const lost = setup({ "PATCH subscriptions": { status: 504, body: {} } });
    expect(await (await lost.end({ end: true, reason: "Firma istedi" })).json()).toEqual({
      error: "polar_unknown",
    });
    expect(refused.applySubscription).not.toHaveBeenCalled();
    const { end } = setup(answers, {
      logEnd: async () => {
        throw new Error("db");
      },
    });
    const res = await end({ end: true, reason: "Firma istedi" });
    expect([res.status, await res.json()]).toEqual([500, { error: "not_logged" }]);
  });
});

describe("HQ defines a coupon", () => {
  const coupon = { name: "Hoş geldiniz", percent: 20, duration: "months", months: 3 };
  const answers = { "POST discounts": { status: 201, body: { id: "disc_1" } } };

  it("creates it in Polar without a code, then stores it as the caller", async () => {
    const { post, calls, backend } = setup(answers, {}, ["hq.plans.manage"]);
    expect((await post("coupons", coupon)).status).toBe(201);
    expect(calls).toEqual([
      [
        "POST",
        "/v1/discounts/",
        {
          name: "Hoş geldiniz",
          type: "percentage",
          basis_points: 2000,
          duration: "repeating",
          duration_in_months: 3,
        },
      ],
    ]);
    expect(backend.createCoupon).toHaveBeenCalledWith("at", coupon, "disc_1");
  });

  it("asks Polar nothing for a taken name, wrong terms or without the key", async () => {
    const taken = setup(answers, { couponNameTaken: async () => true }, ["hq.plans.manage"]);
    expect((await taken.post("coupons", coupon)).status).toBe(409);
    const ok = setup(answers, {}, ["hq.plans.manage"]);
    expect((await ok.post("coupons", { ...coupon, percent: 100 })).status).toBe(400);
    const viewer = setup(answers);
    expect((await viewer.post("coupons", coupon)).status).toBe(403);
    expect([...taken.calls, ...ok.calls, ...viewer.calls]).toEqual([]);
  });
});

describe("HQ gives a firm a coupon", () => {
  const COUPON = "00000000-0000-4000-a000-0000000000c1";
  const answers = { "PATCH subscriptions": { body: sub } };
  const path = `tenants/${ID}/coupon`;
  const give = { couponId: COUPON, reason: " Erken kayıt " };
  const card = (status: string | null, canceling = false) => ({
    card: async () => ({
      ids: status ? ["s2"] : [],
      currentId: status && "s2",
      status,
      canceling,
    }),
  });

  it("changes a running card subscription in Polar first, and takes it away with null", async () => {
    const { post, calls, backend } = setup(answers);
    expect((await post(path, give)).status).toBe(200);
    expect((await post(path, { couponId: null, reason: "Yanlış" })).status).toBe(200);
    expect(calls.map((c) => c[2])).toEqual([{ discount_id: "disc_1" }, { discount_id: null }]);
    expect(vi.mocked(backend.setCoupon).mock.calls).toEqual([
      ["at", ID, COUPON, "Erken kayıt", "s2"],
      ["at", ID, null, "Yanlış", "s2"],
    ]);
  });

  it("only stores it for a firm without a running card subscription", async () => {
    for (const status of [null, "canceled"]) {
      const { post, calls, backend } = setup({}, card(status));
      expect((await post(path, give)).status).toBe(200);
      expect(calls).toEqual([]);
      expect(backend.setCoupon).toHaveBeenCalledWith("at", ID, COUPON, "Erken kayıt", null);
    }
  });

  it("changes nothing when it could not count, does not fit or nobody may", async () => {
    const bad = [
      [setup(answers, card("past_due")), 409],
      [setup(answers, card("active", true)), 409],
      [setup(answers, { couponDiscount: async () => null }), 409],
      [setup(answers, {}, ["hq.tenants.view"]), 403],
    ] as const;
    for (const [s, status] of bad) {
      expect((await s.post(path, give)).status).toBe(status);
      expect(s.calls).toEqual([]);
      expect(s.backend.setCoupon).not.toHaveBeenCalled();
    }
    const { post } = setup(answers);
    expect((await post(path, { reason: "Erken kayıt" })).status).toBe(400);
    expect((await post(path, { ...give, reason: " x " })).status).toBe(400);
  });

  it("says that a retry is needed when Polar has it and we do not", async () => {
    const failing = {
      setCoupon: async () => {
        throw new Error("db");
      },
    };
    const half = await setup(answers, failing).post(path, give);
    expect([half.status, await half.json()]).toEqual([500, { error: "coupon_half" }]);
    const none = await setup({}, { ...card(null), ...failing }).post(path, give);
    expect(await none.json()).toEqual({ error: "coupon_failed" });
  });
});
