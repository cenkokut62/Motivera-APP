import { publicPlan, type PlanRecord } from "@motivera/shared";
import type { FeatureKey } from "@motivera/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Polar, createPolar } from "../polar";
import type { PlanRow, PlansBackend } from "./hq-plans";

const plan = {
  name: "Profesyonel",
  description: "Büyüyen ekipler için",
  monthlyPrice: 8900,
  yearlyPrice: 89000,
  minSeats: 5,
  storageGb: 50,
  smsPerMonth: 1000,
  flowLimit: null,
  features: ["flows", "leave"] as FeatureKey[],
  tagline: "50 kişiye kadar",
  badge: null,
  isFeatured: false,
  sortOrder: 1,
  highlights: ["Öncelikli destek"],
};
const row: PlanRow = {
  ...plan,
  id: "p1",
  isActive: true,
  polarMonthlyProductId: "pm",
  polarYearlyProductId: "py",
};

function setup(overrides: Partial<PlansBackend> = {}, polarOverrides: Partial<Polar> = {}) {
  const backend: PlansBackend = {
    canManage: vi.fn(async () => true),
    get: vi.fn(async () => row),
    listPublic: vi.fn(async () => []),
    insert: vi.fn(async () => ({ id: "p1" })),
    update: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async () => undefined),
    ...overrides,
  };
  const polar: Polar = {
    createProduct: vi.fn(async (p) => (p.interval === "month" ? "pm" : "py")),
    updateProduct: vi.fn(async () => undefined),
    createCheckout: vi.fn(),
    portalUrl: vi.fn(),
    updateSeats: vi.fn(),
    period: vi.fn(),
    seatPrice: vi.fn(),
    cardBilling: vi.fn(),
    recentOrders: vi.fn(),
    setCancelAtPeriodEnd: vi.fn(),
    createDiscount: vi.fn(),
    setDiscount: vi.fn(),
    ...polarOverrides,
  };
  const app = createApp({
    signup: null,
    auth: null,
    plans: backend,
    polar,
    sendMail: null,
    sendSms: null,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  return { app, backend, polar };
}

const send = (
  app: ReturnType<typeof createApp>,
  path: string,
  method: string,
  body: unknown,
  token: string | null = "at",
) =>
  app.request(`/v1/hq${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe("HQ plans", () => {
  it("needs a session with hq.plans.manage", async () => {
    expect((await send(setup().app, "/plans", "POST", plan, null)).status).toBe(401);
    const { app } = setup({ canManage: vi.fn(async () => false) });
    expect((await send(app, "/plans", "POST", plan)).status).toBe(403);
  });

  it("creates a monthly and a yearly Polar product, then links them", async () => {
    const { app, backend, polar } = setup();
    const res = await send(app, "/plans", "POST", plan);
    expect(res.status).toBe(201);
    expect(polar.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({ interval: "month", seatPrice: 8900, minSeats: 5, planId: "p1" }),
    );
    expect(polar.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({ interval: "year", seatPrice: 89000 }),
    );
    expect(backend.update).toHaveBeenCalledWith("p1", {
      polarMonthlyProductId: "pm",
      polarYearlyProductId: "py",
    });
  });

  it("rejects bad input and taken names", async () => {
    const bad = await send(setup().app, "/plans", "POST", { ...plan, monthlyPrice: -1 });
    expect(bad.status).toBe(400);
    expect(
      ((await bad.json()) as { fields: Record<string, string> }).fields.monthlyPrice,
    ).toBeTruthy();
    const { app } = setup({ insert: vi.fn(async () => ({ error: "duplicate" as const })) });
    expect((await send(app, "/plans", "POST", plan)).status).toBe(409);
  });

  it("rejects unknown modules and a module without the one it stands on", async () => {
    for (const features of [[], ["bordro"], ["leave"]]) {
      const { app, polar } = setup();
      const res = await send(app, "/plans/p1", "PUT", { ...plan, features });
      expect(res.status).toBe(400);
      expect(
        ((await res.json()) as { fields: Record<string, string> }).fields.features,
      ).toBeTruthy();
      expect(polar.updateProduct).not.toHaveBeenCalled();
    }
  });

  it("removes the package when Polar fails", async () => {
    const { app, backend } = setup(
      {},
      {
        createProduct: vi.fn(async () => {
          throw new Error("polar POST products: 422");
        }),
      },
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await send(app, "/plans", "POST", plan)).status).toBe(502);
    expect(backend.remove).toHaveBeenCalledWith("p1");
  });

  it("sends a new price only when the price changes", async () => {
    const { app, polar } = setup();
    await send(app, "/plans/p1", "PUT", { ...plan, monthlyPrice: 9900 });
    expect(polar.updateProduct).toHaveBeenCalledWith("pm", {
      name: "Profesyonel (Aylık)",
      description: plan.description,
      price: { seatPrice: 9900, minSeats: 5 },
    });
    expect(polar.updateProduct).toHaveBeenCalledWith("py", {
      name: "Profesyonel (Yıllık)",
      description: plan.description,
    });
  });

  it("archives both products", async () => {
    const { app, polar, backend } = setup();
    const res = await send(app, "/plans/p1/active", "POST", { active: false });
    expect(res.status).toBe(200);
    expect(polar.updateProduct).toHaveBeenCalledWith("pm", { archived: true });
    expect(polar.updateProduct).toHaveBeenCalledWith("py", { archived: true });
    expect(backend.update).toHaveBeenCalledWith("p1", { isActive: false });
  });
});

describe("createPolar", () => {
  it("is off without a token and posts seat-based TRY prices to the sandbox", async () => {
    expect(createPolar(undefined, "sandbox")).toBeNull();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ id: "prod" })));
    const polar = createPolar("tok", "sandbox", fetchFn as unknown as typeof fetch)!;
    const id = await polar.createProduct({
      name: "Başlangıç",
      description: null,
      interval: "year",
      seatPrice: 49000,
      minSeats: 1,
      planId: "p1",
    });
    expect(id).toBe("prod");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox-api.polar.sh/v1/products/");
    expect((init.headers as Record<string, string>)["polar-version"]).toBe("2027-01");
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: "Başlangıç (Yıllık)",
      recurring_interval: "year",
      prices: [
        {
          amount_type: "seat_based",
          price_currency: "try",
          tiers: { type: "volume", tiers: [{ unit_amount: 49000, bound: null }] },
          minimum_units: 1,
        },
      ],
      metadata: { plan_id: "p1", interval: "year" },
    });
  });
});

describe("public price list", () => {
  it("answers without a token and passes only what the backend calls public", async () => {
    const listPublic = vi.fn(async () => [
      publicPlan({ ...record, polar_monthly_product_id: "pm" } as PlanRecord),
    ]);
    const res = await setup({ listPublic }).app.request("/v1/plans");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"monthlyPrice":8900');
    expect(text).not.toMatch(/"id"|polar|"pm"/);
  });
});

const record = {
  id: "p1",
  name: "Profesyonel",
  description: null,
  monthly_price: 8900,
  yearly_price: 89000,
  min_seats: 5,
  storage_gb: 50,
  sms_per_month: 1000,
  flow_limit: null,
  is_active: true,
};
