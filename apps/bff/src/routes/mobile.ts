import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import { createRateLimiter } from "../rate-limit";
import { sameSecret } from "./cron";

type Platform = "ios" | "android";

export interface MobileVersions {
  minVersion: string;
  latestVersion: string;
  storeUrl: string | null;
  /** What is new in latestVersion; left out of the answer when empty. */
  note?: string | null;
}

/** A row of private.mobile_releases. */
export interface MobileRelease {
  kind: "build" | "submit" | "update";
  platform: Platform;
  status: string;
  external_id: string;
  version?: string | null;
  build_number?: string | null;
  runtime_version?: string | null;
  channel?: string | null;
  profile?: string | null;
  distribution?: string | null;
  commit?: string | null;
  message?: string | null;
  archive_url?: string | null;
  build_external_id?: string | null;
  created_at?: string | null;
}

export interface MobileRequestCount {
  day: string;
  platform: Platform;
  version: string;
  update: string;
  n: number;
}

/** Supported versions per platform, set from HQ (public.mobile_app_versions), and what HQ shows beside them. */
export interface MobileBackend {
  versions(platform: Platform): Promise<MobileVersions | null>;
  /** False when the release was already there. */
  recordRelease(release: MobileRelease): Promise<boolean>;
  countRequests(rows: MobileRequestCount[]): Promise<void>;
}

const SEMVER = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const COMMIT = /^[0-9a-f]{7,64}$/;
/** A fingerprint, a version or "exposdk:57.0.0". */
const RUNTIME = /^[\w.:+-]{1,128}$/;

/** -1, 0 or 1 like a sort comparator; both must match SEMVER. */
export function compareVersions(a: string, b: string) {
  const x = SEMVER.exec(a)!.slice(1).map(Number);
  const y = SEMVER.exec(b)!.slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return 0;
}

const isPlatform = (v: unknown): v is Platform => v === "ios" || v === "android";
const text = (v: unknown, max: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const matching = (v: unknown, pattern: RegExp) =>
  typeof v === "string" && pattern.test(v) ? v : null;
/** The day in Istanbul, as Postgres reads it. */
const dayOf = (at: number) =>
  new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/**
 * GET /v1/mobile/config?platform=ios&version=1.2.3[&runtime=…&update=…] (doc §13). Public: the app asks on start,
 * before sign-in, and every 30 minutes. Below the minimum the app must block and send the person to the store.
 */
export function mobileRoutes(
  backend: MobileBackend | null,
  now: () => number = Date.now,
  releaseSecret?: string,
) {
  const app = new Hono();
  const cache = new Map<Platform, { at: number; value: MobileVersions | null }>();
  // High on purpose: a mobile operator puts many phones behind one address. The address is never stored.
  const allowed = createRateLimiter(300, 60_000, now);

  // Requests are added up here and written about once a minute, so a start of the app costs no database write.
  // shortcut: a restart loses the last minute; fine for a trend, not for billing.
  let counts = new Map<string, MobileRequestCount>();
  let flushedAt = now();
  const add = (row: MobileRequestCount) => {
    let r = row;
    let key = [r.day, r.platform, r.version, r.update].join("|");
    // Made-up versions cannot fill the memory; the database puts unknown ones in one row as well.
    if (!counts.has(key) && counts.size >= 500) {
      r = { ...row, version: "unknown", update: "unknown" };
      key = [r.day, r.platform, r.version, r.update].join("|");
    }
    const old = counts.get(key);
    counts.set(key, { ...r, n: r.n + (old?.n ?? 0) });
  };
  const flush = () => {
    if (!backend || counts.size === 0 || now() - flushedAt < 60_000) return;
    flushedAt = now();
    const rows = [...counts.values()];
    counts = new Map();
    // In the background; the answer never waits for it or fails with it.
    backend.countRequests(rows).catch((err: Error) => {
      console.error("mobile_count_failed", err.message);
      rows.forEach(add);
    });
  };

  app.get("/config", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    const platform = c.req.query("platform");
    const version = c.req.query("version") ?? "";
    if (!isPlatform(platform) || !SEMVER.test(version)) return c.json({ error: "validation" }, 400);
    if (!allowed(clientIp((h) => c.req.header(h)))) return c.json({ error: "rate_limited" }, 429);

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

    // A badly written optional value never costs the person the answer; it is counted as unknown.
    const runtime = c.req.query("runtime");
    const sent = c.req.query("update") ?? "";
    const known = sent === "" || sent === "embedded" || UUID.test(sent);
    const fine = known && (!runtime || RUNTIME.test(runtime));
    add({ day: dayOf(now()), platform, version, update: fine ? sent : "unknown", n: 1 });
    flush();

    const update =
      compareVersions(version, v.minVersion) < 0
        ? "required"
        : compareVersions(version, v.latestVersion) < 0
          ? "available"
          : "none";
    // private: a shared cache in between would hide requests from the count.
    c.header("cache-control", "private, max-age=60");
    const { note, ...versions } = v;
    return c.json({ platform, ...versions, update, ...(note ? { note } : {}) });
  });

  /** After `eas update`, by the publish command; EAS has no webhook for updates. */
  app.post("/releases", async (c) => {
    if (!releaseSecret || !backend) return c.json({ error: "not_configured" }, 503);
    if (!sameSecret(c.req.header("authorization")?.replace(/^Bearer /, ""), releaseSecret))
      return c.json({ error: "unauthorized" }, 401);
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = matching(b?.updateGroupId, UUID);
    const runtime = matching(b?.runtimeVersion, RUNTIME);
    const channel = text(b?.channel, 100);
    if (
      !b ||
      !id ||
      !isPlatform(b.platform) ||
      !runtime ||
      !channel ||
      (b.commit != null && !matching(b.commit, COMMIT))
    )
      return c.json({ error: "validation" }, 400);
    return record(c, backend, {
      kind: "update",
      platform: b.platform,
      status: "finished",
      external_id: id,
      runtime_version: runtime,
      channel,
      message: text(b.message, 500),
      commit: matching(b.commit, COMMIT),
    });
  });

  return app;
}

async function record(
  c: { json: (body: object, status?: 200 | 500) => Response },
  backend: MobileBackend,
  release: MobileRelease,
) {
  try {
    return c.json({ ok: true, duplicate: !(await backend.recordRelease(release)) });
  } catch (err) {
    // 500 makes EAS (or the command) try again.
    console.error("mobile_release_failed", (err as Error).message);
    return c.json({ error: "failed" }, 500);
  }
}

interface EasEvent {
  id?: unknown;
  platform?: unknown;
  status?: unknown;
  completedAt?: unknown;
  artifacts?: { buildUrl?: unknown };
  metadata?: Record<string, unknown>;
  error?: { message?: unknown };
  /** SUBMIT only. */
  submissionDetailsPageUrl?: unknown;
  archiveUrl?: unknown;
  turtleBuildId?: unknown;
  submissionInfo?: { error?: { message?: unknown } };
}

/** An EAS webhook body as a row, or null when it is none we keep. BUILD and SUBMIT carry no event name. */
export function releaseOf(e: EasEvent | null): MobileRelease | null {
  const id = text(e?.id, 100);
  if (!e || !id || !isPlatform(e.platform)) return null;
  if (typeof e.status !== "string" || !["finished", "errored", "canceled"].includes(e.status))
    return null;
  const done = typeof e.completedAt === "string" ? Date.parse(e.completedAt) : NaN;
  const base = {
    platform: e.platform,
    status: e.status,
    external_id: id,
    created_at: Number.isNaN(done) ? null : new Date(done).toISOString(),
  };
  if (e.submissionDetailsPageUrl || e.submissionInfo || e.archiveUrl)
    return {
      ...base,
      kind: "submit",
      message: text(e.submissionInfo?.error?.message, 500),
      archive_url: text(e.archiveUrl, 2000),
      build_external_id: text(e.turtleBuildId, 100),
    };
  const m = e.metadata ?? {};
  return {
    ...base,
    kind: "build",
    version: matching(m.appVersion, SEMVER),
    build_number: text(m.appBuildVersion, 40),
    runtime_version: text(m.runtimeVersion, 128),
    channel: text(m.channel, 100),
    profile: text(m.buildProfile, 100),
    distribution: text(m.distribution, 40),
    commit: matching(m.gitCommitHash, COMMIT),
    message: text(e.error?.message, 500) ?? text(m.message, 500) ?? text(m.gitCommitMessage, 500),
    archive_url: text(e.artifacts?.buildUrl, 2000),
  };
}

/** POST /v1/webhooks/eas: finished builds and store submissions. Header expo-signature: "sha1=" + HMAC-SHA1 of the body. */
export function easWebhookRoutes(secret: string | undefined, backend: MobileBackend | null) {
  const app = new Hono();
  app.post("/", async (c) => {
    if (!secret || !backend) return c.json({ error: "not_configured" }, 503);
    const body = Buffer.from(await c.req.arrayBuffer());
    const expected = `sha1=${createHmac("sha1", secret).update(body).digest("hex")}`;
    if (!sameSecret(c.req.header("expo-signature"), expected))
      return c.json({ error: "invalid_signature" }, 401);
    let event: EasEvent | null = null;
    try {
      event = JSON.parse(body.toString("utf8")) as EasEvent;
    } catch {
      // Signed but unreadable: a retry would bring the same.
    }
    const release = releaseOf(event);
    if (!release) {
      console.warn("eas webhook: nothing to record");
      return c.json({ ok: true, ignored: true });
    }
    return record(c, backend, release);
  });
  return app;
}
