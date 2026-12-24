/** One platform as rpc hq_mobile returns it. */
export interface MobilePlatform {
  platform: "ios" | "android";
  min: string;
  latest: string;
  store_url: string | null;
  note: string | null;
  updated_at: string;
  updated_by: string | null;
  /** The minimum can be one of these; newest first. */
  live_versions: string[];
  last_update: { created_at: string; message: string | null; channel: string | null } | null;
  /** Newest first. */
  releases: MobileRelease[];
  requests: MobileRequests[];
}
export interface MobileRelease {
  id: string;
  kind: "build" | "submit" | "update";
  version: string | null;
  build_number: string | null;
  channel: string | null;
  profile: string | null;
  distribution: string | null;
  status: "finished" | "errored" | "canceled";
  message: string | null;
  created_at: string;
  store_live_at: string | null;
}
/** Requests of the last seven days. "unknown": not a version or update of ours; update "": the app did not say. */
export interface MobileRequests {
  version: string;
  update: string;
  update_at: string | null;
  n: number;
}

/** Nothing is blocked (as the minimum) or offered (as the store version). */
export const NO_MINIMUM = "0.0.0";
export const MOBILE_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export function versionBelow(a: string, b: string) {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]!;
  return false;
}

/** One button per version: on its newest record, until the version is marked or a newer one is live. */
export function canGoLive(r: MobileRelease, info: MobilePlatform) {
  const fits = (x: MobileRelease) =>
    x.kind !== "update" &&
    x.status === "finished" &&
    x.distribution !== "internal" &&
    x.version === r.version;
  return (
    r.version !== null &&
    fits(r) &&
    !versionBelow(r.version, info.latest) &&
    !info.releases.some((x) => x.version === r.version && x.store_live_at) &&
    info.releases.find(fits) === r
  );
}

/** Which part of the requests a new minimum would block, and which part cannot be told. */
export function shareBelow(requests: MobileRequests[], version: string) {
  const sum = (rows: MobileRequests[]) => rows.reduce((n, r) => n + r.n, 0);
  const total = sum(requests);
  const part = (rows: MobileRequests[]) => (total ? sum(rows) / total : 0);
  return {
    total,
    below: part(
      requests.filter((r) => MOBILE_VERSION.test(r.version) && versionBelow(r.version, version)),
    ),
    unknown: part(requests.filter((r) => !MOBILE_VERSION.test(r.version))),
  };
}

/** MobileRequests per version (newest first, unknown last) and per remote update (most first). */
export function requestTotals(requests: MobileRequests[]) {
  const group = (key: "version" | "update") => {
    const m = new Map<string, { key: string; n: number; at: string | null }>();
    for (const r of requests) {
      const old = m.get(r[key]);
      m.set(r[key], { key: r[key], n: r.n + (old?.n ?? 0), at: r.update_at });
    }
    return [...m.values()];
  };
  const known = (v: string) => MOBILE_VERSION.test(v);
  return {
    versions: group("version").sort((a, b) =>
      known(a.key) && known(b.key)
        ? versionBelow(a.key, b.key)
          ? 1
          : -1
        : Number(known(b.key)) - Number(known(a.key)),
    ),
    updates: group("update").sort((a, b) => b.n - a.n),
  };
}

/** Small but not nothing stays visible: "%1'den az" reads differently from "%0". */
export function requestPercent(part: number) {
  if (part > 0 && part < 0.01) return "%1'den az";
  return `%${Math.round(part * 100)}`;
}
