/** "45.000,50", "45.000" or "45000.50" → number; empty → null, unreadable → NaN. */
export function parseMoney(v: string): number | null {
  const t = v.trim().replace(/\s/g, "");
  if (!t) return null;
  // Turkish typing: a comma is the decimal mark, and dots before groups of three are thousands.
  const n = Number(
    t.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t,
  );
  return Number.isFinite(n) ? n : Number.NaN;
}
