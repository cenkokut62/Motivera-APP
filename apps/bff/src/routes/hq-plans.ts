import { type PlanInput, planSchema, type PublicPlan } from "@motivera/shared";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { type Polar, productName } from "../polar";

export interface PlanRow extends PlanInput {
  id: string;
  isActive: boolean;
  polarMonthlyProductId: string | null;
  polarYearlyProductId: string | null;
}

export interface PlansBackend {
  /** True when the bearer holds hq.plans.manage (2FA session). */
  canManage(accessToken: string): Promise<boolean>;
  get(id: string): Promise<PlanRow | null>;
  /** Active packages in card order, as anyone may see them. */
  listPublic(): Promise<PublicPlan[]>;
  /** "duplicate" when the name is taken. */
  insert(plan: PlanInput): Promise<{ id: string } | { error: "duplicate" }>;
  update(
    id: string,
    patch: Partial<PlanInput> & {
      isActive?: boolean;
      polarMonthlyProductId?: string;
      polarYearlyProductId?: string;
    },
  ): Promise<{ ok: true } | { error: "duplicate" }>;
  remove(id: string): Promise<void>;
}

const INTERVALS = [
  ["month", "monthlyPrice", "polarMonthlyProductId"],
  ["year", "yearlyPrice", "polarYearlyProductId"],
] as const;

/**
 * HQ package management (bearer: an HQ session with hq.plans.manage). Polar first, then the DB,
 * so a package never shows a price that Polar does not charge.
 */
export function hqPlansRoutes(backend: PlansBackend | null, polar: Polar | null) {
  const app = new Hono();

  const guard = createMiddleware(async (c, next) => {
    if (!backend || !polar) return c.json({ error: "unavailable" }, 503);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    if (!(await backend.canManage(token))) return c.json({ error: "forbidden" }, 403);
    await next();
  });
  app.use("/plans", guard);
  app.use("/plans/*", guard);

  async function parse(body: Promise<unknown>) {
    const parsed = planSchema.safeParse(await body.catch(() => null));
    if (parsed.success) return { plan: parsed.data };
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
    return { fields };
  }

  app.post("/plans", async (c) => {
    const { plan, fields } = await parse(c.req.json());
    if (!plan) return c.json({ error: "validation", fields }, 400);
    const row = await backend!.insert(plan);
    if ("error" in row) return c.json({ error: "duplicate" }, 409);
    try {
      const [monthly, yearly] = await Promise.all(
        INTERVALS.map(([interval, price]) =>
          polar!.createProduct({
            name: plan.name,
            description: plan.description,
            interval,
            seatPrice: plan[price],
            minSeats: plan.minSeats,
            planId: row.id,
          }),
        ),
      );
      await backend!.update(row.id, {
        polarMonthlyProductId: monthly,
        polarYearlyProductId: yearly,
      });
    } catch (err) {
      // shortcut: a product created before the failure stays in Polar (unlinked); archive it by hand.
      await backend!.remove(row.id);
      console.error("hq plans: create failed", (err as Error).message);
      return c.json({ error: "polar" }, 502);
    }
    return c.json({ id: row.id }, 201);
  });

  app.put("/plans/:id", async (c) => {
    const { plan, fields } = await parse(c.req.json());
    if (!plan) return c.json({ error: "validation", fields }, 400);
    const old = await backend!.get(c.req.param("id"));
    if (!old) return c.json({ error: "not_found" }, 404);
    try {
      await Promise.all(
        INTERVALS.map(([interval, price, productId]) => {
          const id = old[productId];
          if (!id) throw new Error("plan has no Polar product");
          const priceChanged = old[price] !== plan[price] || old.minSeats !== plan.minSeats;
          return polar!.updateProduct(id, {
            name: productName(plan.name, interval),
            description: plan.description,
            ...(priceChanged && { price: { seatPrice: plan[price], minSeats: plan.minSeats } }),
          });
        }),
      );
    } catch (err) {
      console.error("hq plans: update failed", (err as Error).message);
      return c.json({ error: "polar" }, 502);
    }
    // shortcut: a name taken meanwhile leaves Polar renamed; the next save fixes it.
    const saved = await backend!.update(old.id, plan);
    if ("error" in saved) return c.json({ error: "duplicate" }, 409);
    return c.json({ id: old.id });
  });

  /** Archive or bring back: archived packages are not offered at checkout. */
  app.post("/plans/:id/active", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { active?: unknown } | null;
    if (typeof body?.active !== "boolean") return c.json({ error: "validation" }, 400);
    const old = await backend!.get(c.req.param("id"));
    if (!old) return c.json({ error: "not_found" }, 404);
    try {
      await Promise.all(
        [old.polarMonthlyProductId, old.polarYearlyProductId]
          .filter((id): id is string => Boolean(id))
          .map((id) => polar!.updateProduct(id, { archived: !body.active })),
      );
    } catch (err) {
      console.error("hq plans: archive failed", (err as Error).message);
      return c.json({ error: "polar" }, 502);
    }
    await backend!.update(old.id, { isActive: body.active });
    return c.json({ id: old.id, active: body.active });
  });

  return app;
}
