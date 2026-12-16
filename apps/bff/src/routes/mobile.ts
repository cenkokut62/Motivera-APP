import { Hono } from "hono";

export interface MobileVersions {
  minVersion: string;
  latestVersion: string;
  storeUrl: string | null;
}

/** Supported versions per platform, set from HQ (public.mobile_app_versions). */
export interface MobileBackend {
  versions(platform: "ios" | "android"): Promise<MobileVersions | null>;
}

const SEMVER = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;

/** -1, 0 or 1 like a sort comparator; both must match SEMVER. */
export function compareVersions(a: string, b: string) {
  const x = SEMVER.exec(a)!.slice(1).map(Number);
  const y = SEMVER.exec(b)!.slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return 0;
}

/**
 * GET /v1/mobile/config?platform=ios&version=1.2.3 (doc §13, PR 2.4f). Public: the app asks on
 * start, before sign-in. Below the minimum the app must block and send the person to the store.
 */
export function mobileRoutes(backend: MobileBackend | null, now: () => number = Date.now) {
  const app = new Hono();
  const cache = new Map<string, { at: number; value: MobileVersions | null }>();

  app.get("/config", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    const platform = c.req.query("platform");
    const version = c.req.query("version") ?? "";
    if ((platform !== "ios" && platform !== "android") || !SEMVER.test(version))
      return c.json({ error: "validation" }, 400);

    let hit = cache.get(platform);
    if (!hit || now() - hit.at > 60_000) {
      try {
        hit = { at: now(), value: await backend.versions(platform) };
      } catch (err) {
        // The documented answer is 503, on which the app keeps opening; never a bare 500.
        console.error("mobile_config_failed", (err as Error).message);
        return c.json({ error: "unavailable" }, 503);
      }
      cache.set(platform, hit);
    }
    const v = hit.value;
    if (!v) return c.json({ error: "unavailable" }, 503);
    const update =
      compareVersions(version, v.minVersion) < 0
        ? "required"
        : compareVersions(version, v.latestVersion) < 0
          ? "available"
          : "none";
    c.header("cache-control", "public, max-age=60");
    return c.json({ platform, ...v, update });
  });

  return app;
}
