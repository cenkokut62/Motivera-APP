// Hostinger's proxy writes X-Real-IP itself and appends to X-Forwarded-For, so only those two places are
// the proxy's word (measured live 2026-12-25). Earlier hops in X-Forwarded-For are whatever the caller sent.
export const clientIp = (h: (name: string) => string | undefined) =>
  h("x-real-ip")?.trim() || h("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
