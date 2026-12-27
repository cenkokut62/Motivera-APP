import { t } from "@motivera/ui/i18n";
export type Period =
  "this_month" | "last_week" | "last_month" | "last_30_days" | "this_year" | "custom";

export const PERIOD_LABEL: Record<Period, string> = {
  this_year: t("Bu yıl"),
  last_30_days: t("Son 30 gün"),
  this_month: t("Bu ay"),
  last_month: t("Geçen ay"),
  last_week: t("Geçen hafta"),
  custom: t("Tarih seç"),
};

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** First and last day of a period, seen from today; weeks run Monday to Sunday. */
export function periodRange(period: Exclude<Period, "custom">, today = new Date()) {
  const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()];
  const monday = d - ((today.getDay() + 6) % 7);
  const [from, to] = {
    this_year: [new Date(y, 0, 1), new Date(y, 11, 31)],
    this_month: [new Date(y, m, 1), new Date(y, m + 1, 0)],
    last_month: [new Date(y, m - 1, 1), new Date(y, m, 0)],
    last_week: [new Date(y, m, monday - 7), new Date(y, m, monday - 1)],
    last_30_days: [new Date(y, m, d - 29), new Date(y, m, d)],
  }[period] as [Date, Date];
  return { from: iso(from), to: iso(to) };
}
