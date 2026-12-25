import { createHash } from "node:crypto";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import { createRateLimiter } from "../rate-limit";

export const FIRM_API_RESOURCES = ["employees", "departments", "leave"] as const;

export interface FirmApiBackend {
  /** api_read: "key" = unknown or closed key, "scope" = the key may not read this. */
  read(
    keyHash: string,
    resource: string,
    after: string | null,
    limit: number,
  ): Promise<"key" | "scope" | { data: unknown[]; next: string | null }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /firm/v1/{employees|departments|leave}?after=<id>&limit=<1..500> with "Authorization: Bearer mk_…".
 * Server to server: no CORS. The key is never logged; only its hash leaves this file.
 */
export function firmApiRoutes(backend: FirmApiBackend | null, now?: () => number) {
  const app = new Hono();
  const perKey = createRateLimiter(120, 60_000, now);
  const badKeys = createRateLimiter(20, 60_000, now);

  app.get("/:resource", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    const resource = c.req.param("resource");
    if (!(FIRM_API_RESOURCES as readonly string[]).includes(resource))
      return c.json({ error: "not_found" }, 404);
    const ip = clientIp((h) => c.req.header(h));
    const key = c.req.header("authorization")?.match(/^Bearer (mk_[0-9a-f]{64})$/)?.[1];
    if (!key)
      return badKeys(ip)
        ? c.json({ error: "unauthorized" }, 401)
        : c.json({ error: "rate_limited" }, 429);
    const hash = createHash("sha256").update(key).digest("hex");
    if (!perKey(hash)) return c.json({ error: "rate_limited" }, 429);
    const after = c.req.query("after") ?? null;
    if (after && !UUID.test(after)) return c.json({ error: "invalid_after" }, 400);
    try {
      const out = await backend.read(hash, resource, after, Number(c.req.query("limit")) || 100);
      if (out === "scope") return c.json({ error: "forbidden" }, 403);
      if (out === "key")
        return badKeys(ip)
          ? c.json({ error: "unauthorized" }, 401)
          : c.json({ error: "rate_limited" }, 429);
      c.header("cache-control", "no-store");
      return c.json(out);
    } catch (err) {
      console.error("firm_api_failed", (err as Error).message);
      return c.json({ error: "failed" }, 500);
    }
  });
  return app;
}
