import { t } from "@motivera/ui/i18n";
import { lasts } from "./leave-calendar";

export const ABSENCE_KINDS = {
  no_show: t("Gelmedi"),
  late: t("Geç geldi"),
  left_early: t("Erken çıktı"),
} as const;
export type AbsenceKind = keyof typeof ABSENCE_KINDS;

export interface Absence {
  id: string;
  employee_id: string;
  kind: AbsenceKind;
  on_date: string;
  ends_on: string;
  /** Null on records written before times were kept. */
  at_time: string | null;
  minutes: number | null;
  days: number | null;
}
export const ABSENCE_COLUMNS = "id, employee_id, kind, on_date, ends_on, at_time, minutes, days";

/** "40 dakika · Geliş 09:40"; empty when there is nothing beyond the date. */
export function absenceDetail(a: Absence) {
  if (a.kind === "no_show") return a.days ? t("{count} iş günü", { count: a.days }) : "";
  if (!a.at_time) return "";
  const at = a.at_time.slice(0, 5);
  const when =
    a.kind === "late" ? t("Geliş {time}", { time: at }) : t("Çıkış {time}", { time: at });
  return a.minutes ? `${lasts(a.minutes)} · ${when}` : when;
}
