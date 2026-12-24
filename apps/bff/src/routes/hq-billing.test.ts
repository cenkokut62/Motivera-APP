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
  const end = (body: unknown) =>
    app.request(`/v1/hq/tenants/${ID}/card/end`, {
      method: "POST",
      headers: { authorization: "Bearer at", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, backend, calls, applySubscription, read, end };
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
