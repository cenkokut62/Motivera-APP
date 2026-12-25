import { Hono } from "hono";
import {
  type ReferenceBackend,
  type ReferenceSource,
  type refreshLists as RefreshLists,
} from "../reference-lists";
import type { HqPermissionCheck } from "./hq-sms";

const PER_HOUR = 6;

/** POST /v1/hq/lists/:source/refresh (bearer: HQ session with hq.system.view): reads one source again now. */
export function hqListRoutes(
  can: HqPermissionCheck | null,
  backend: ReferenceBackend | null,
  refreshLists: typeof RefreshLists,
  now: () => number = Date.now,
  /** Calls the same route the Hostinger cron calls; false when it did not finish. */
  runWorker: ((name: "outbox" | "lifecycle") => Promise<boolean>) | null = null,
) {
  const app = new Hono();
  // shortcut: per-process, fine for one BFF instance.
  let runs: number[] = [];

  app.post("/lists/:source/refresh", async (c) => {
    if (!can || !backend) return c.json({ error: "unavailable" }, 503);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    if (!(await can(token, "hq.system.view"))) return c.json({ error: "forbidden" }, 403);
    const source = c.req.param("source") as ReferenceSource;
    if (source !== "address" && source !== "university") return c.json({ error: "not_found" }, 404);
    // The sources are public sites: HQ as a whole asks them only a few times an hour.
    runs = runs.filter((t) => now() - t < 60 * 60 * 1000);
    if (runs.length >= PER_HOUR) return c.json({ error: "rate_limited" }, 429);
    runs.push(now());
    const { failed } = await refreshLists(backend, [source]);
    return failed ? c.json({ error: "source_failed" }, 502) : c.json({ ok: true });
  });

  // POST /v1/hq/workers/:name/run (hq.system.manage): one run now instead of waiting for the next one.
  app.post("/workers/:name/run", async (c) => {
    if (!can || !runWorker) return c.json({ error: "unavailable" }, 503);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    if (!(await can(token, "hq.system.manage"))) return c.json({ error: "forbidden" }, 403);
    const name = c.req.param("name");
    if (name !== "outbox" && name !== "lifecycle") return c.json({ error: "not_found" }, 404);
    return (await runWorker(name)) ? c.json({ ok: true }) : c.json({ error: "failed" }, 502);
  });

  return app;
}
