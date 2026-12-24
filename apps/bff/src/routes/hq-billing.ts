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
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A firm's card subscription for HQ (bearer: an HQ session). GET /v1/hq/tenants/:id/card reads its payments live
 * from Polar; POST /v1/hq/tenants/:id/card/end { end, reason } ends it after the paid period or takes that back.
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

  return app;
}
