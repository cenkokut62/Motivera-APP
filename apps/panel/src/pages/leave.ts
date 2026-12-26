import { t } from "@motivera/ui/i18n";
/** Days as people write them: "14", "0,5", "-2". Returns null when it is not a usable amount. */
export function parseDays(text: string, allowZero = false): number | null {
  const n = Number(text.trim().replace(",", "."));
  if (!Number.isFinite(n) || Math.abs(n) > 999) return null;
  if (Math.round(n * 2) / 2 !== n) return null; // whole or half days only
  if (n === 0 && !allowZero) return null;
  if (allowZero && n < 0) return null;
  return n;
}

export function fmtDays(n: number): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(n);
}

export function entryLabel(e: { kind: string; note: string | null }): string {
  const base =
    e.kind === "opening"
      ? t("Başlangıç bakiyesi")
      : e.kind === "used"
        ? t("İzin kullanımı")
        : t("Düzeltme");
  return e.note ? `${base} · ${e.note}` : base;
}
