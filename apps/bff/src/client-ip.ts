// shortcut: first X-Forwarded-For hop as set by Hostinger's proxy; spoofable if the proxy appends instead of overwriting.
export const clientIp = (h: (name: string) => string | undefined) =>
  h("x-forwarded-for")?.split(",")[0]?.trim() || h("x-real-ip") || "unknown";
