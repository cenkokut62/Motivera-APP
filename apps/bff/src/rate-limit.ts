// shortcut: in-memory fixed window; Hostinger runs one Node process and counters reset on restart.
// Move to Postgres when the BFF runs more than one instance.
const MAX_KEYS = 20_000;

/** One IPv6 caller usually holds a whole /64, so changing the address must not reset the count. */
export function limitKey(key: string): string {
  if (!key.includes(":") || key.includes("@") || key.includes(".")) return key;
  const [head, tail] = key.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (raw: string): boolean => {
    const t = now();
    const key = limitKey(raw);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      // Never grows past the cap, whatever a flood sends: the oldest counters give way.
      hits.delete(key);
      if (hits.size >= MAX_KEYS)
        for (const k of hits.keys()) {
          hits.delete(k);
          if (hits.size < MAX_KEYS * 0.9) break;
        }
      entry = { count: 0, resetAt: t + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
