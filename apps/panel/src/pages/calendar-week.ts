import { t } from "@motivera/ui/i18n";
// A calendar's week is {"1": [["09:00","18:00"]], …} (ISO weekday → intervals; a missing day is off).
// The form edits one span per day plus one shared lunch break, which becomes two intervals.
export type Interval = [string, string];
export type Week = Record<string, Interval[]>;
export interface DayForm {
  /** ISO weekday "1"–"7". */
  d: string;
  label: string;
  short: string;
  on: boolean;
  from: string;
  to: string;
}
export interface WeekForm {
  days: DayForm[];
  breakFrom: string;
  breakTo: string;
}

const NAMES = [
  [t("Pazartesi"), t("Pzt")],
  [t("Salı"), t("Sal")],
  [t("Çarşamba"), t("Çar")],
  [t("Perşembe"), t("Per")],
  [t("Cuma"), t("Cum")],
  [t("Cumartesi"), t("Cmt")],
  [t("Pazar"), t("Paz")],
] as const;

export function weekToForm(week: Week): WeekForm {
  let breakFrom = "";
  let breakTo = "";
  const days = NAMES.map(([label, short], i): DayForm => {
    const iv = week[String(i + 1)] ?? [];
    const first = iv[0];
    const last = iv[iv.length - 1];
    // shortcut: more than two intervals in a day collapse to one span, when to upgrade: a firm needs split shifts.
    if (iv.length === 2 && !breakFrom && first && last) [breakFrom, breakTo] = [first[1], last[0]];
    const d = String(i + 1);
    return first && last
      ? { d, label, short, on: true, from: first[0], to: last[1] }
      : { d, label, short, on: false, from: "09:00", to: "18:00" };
  });
  return { days, breakFrom, breakTo };
}

export function formToWeek({ days, breakFrom, breakTo }: WeekForm): Week {
  const week: Week = {};
  for (const x of days) {
    if (!x.on) continue;
    // A break outside the day's hours (a short Saturday) does not apply to that day.
    const split = breakFrom && breakTo && x.from < breakFrom && breakTo < x.to;
    week[x.d] = split
      ? [
          [x.from, breakFrom],
          [breakTo, x.to],
        ]
      : [[x.from, x.to]];
  }
  return week;
}

export function weekError({ days, breakFrom, breakTo }: WeekForm): string | null {
  if (!days.some((x) => x.on)) return t("En az bir çalışma günü seçin");
  for (const x of days) {
    if (x.on && !(x.from && x.to && x.from < x.to))
      return t("{label}: bitiş saati başlangıçtan sonra olmalı", { label: x.label });
  }
  if (!breakFrom !== !breakTo) return t("Öğle arasının başlangıç ve bitişini birlikte girin");
  if (breakFrom && breakFrom >= breakTo) return t("Öğle arası bitişi başlangıçtan sonra olmalı");
  return null;
}

/** "Pzt–Cum 09:00–18:00 · Cmt 09:00–13:00": consecutive days with the same hours are grouped. */
export function summarize(week: Week): string {
  const groups: { from: string; to: string; hours: string }[] = [];
  let prev = "";
  NAMES.forEach(([, short], i) => {
    const iv = week[String(i + 1)];
    if (!iv?.length) {
      prev = "";
      return;
    }
    const hours = iv.map(([a, b]) => `${a}–${b}`).join(", ");
    const last = groups[groups.length - 1];
    if (last && prev === hours) last.to = short;
    else groups.push({ from: short, to: short, hours });
    prev = hours;
  });
  return groups.length
    ? groups.map((g) => `${g.from === g.to ? g.from : `${g.from}–${g.to}`} ${g.hours}`).join(" · ")
    : t("Çalışma günü yok");
}

export interface DayRule {
  calendar_id: string | null;
  day: string;
  hours: Interval[] | null;
}
export interface PublicHoliday {
  day: string;
  half_day: boolean;
}

/** The exception that applies to a calendar on a day: its own, else the firm-wide one. */
export function exceptionFor<T extends DayRule>(rules: T[], calendarId: string, day: string) {
  return (
    rules.find((x) => x.day === day && x.calendar_id === calendarId) ??
    rules.find((x) => x.day === day && x.calendar_id === null)
  );
}

/** Working intervals of one day, as private.calendar_day_hours counts them. */
export function dayHours(
  week: Week,
  rule: DayRule | undefined,
  holiday: PublicHoliday | undefined,
  day: string,
): Interval[] {
  if (rule) return rule.hours ?? [];
  const hours = week[String(new Date(`${day}T12:00:00Z`).getUTCDay() || 7)] ?? [];
  if (!holiday) return hours;
  if (!holiday.half_day) return [];
  return hours.filter(([a]) => a < "13:00").map(([a, b]) => [a, b < "13:00" ? b : "13:00"]);
}

export function workHours(intervals: Interval[]): number {
  const min = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return intervals.reduce((sum, [a, b]) => sum + min(b) - min(a), 0) / 60;
}
