import { t } from "@motivera/ui/i18n";

export interface CalendarRow {
  employee_id: string;
  full_name: string;
  from_date: string;
  to_date: string;
  half: boolean;
  pending: boolean;
  run_id: string;
  /** Hours of an hourly leave, otherwise null. */
  start_time?: string | null;
  end_time?: string | null;
  department_id?: string | null;
  department?: string | null;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};

export function monthRange(year: number, month: number) {
  const last = new Date(year, month + 1, 0).getDate();
  return {
    from: `${year}-${pad(month + 1)}-01`,
    to: `${year}-${pad(month + 1)}-${pad(last)}`,
    last,
  };
}

/** Monday-first weeks of a month; "" is a cell outside it. */
export function monthWeeks(year: number, month: number): string[][] {
  const { from, last } = monthRange(year, month);
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const size = Math.ceil((lead + last) / 7) * 7;
  const cells = Array.from({ length: size }, (_, i) =>
    i < lead || i >= lead + last ? "" : from.slice(0, 8) + pad(i - lead + 1),
  );
  return Array.from({ length: size / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export const onDay = (rows: CalendarRow[], day: string) =>
  rows.filter((r) => r.from_date <= day && r.to_date >= day);

export const isPart = (r: CalendarRow) => r.half || !!r.start_time;

export interface Bar {
  col: number;
  size: number;
  from: string;
  to: string;
  rows: CalendarRow[];
}

/** Neighbouring days with exactly the same leaves become one bar, so any head count stays one row. */
export function bars(week: string[], rows: CalendarRow[]): Bar[] {
  const out: Bar[] = [];
  let last = "";
  week.forEach((day, i) => {
    const now = day ? onDay(rows, day) : [];
    const key = now.map((r) => `${r.run_id}:${r.from_date}:${r.start_time ?? ""}`).join(",");
    const prev = out.at(-1);
    if (key && key === last && prev) {
      prev.size++;
      prev.to = day;
    } else if (key) out.push({ col: i + 1, size: 1, from: day, to: day, rows: now });
    last = key;
  });
  return out;
}

/** One entry per person, in the order first seen. */
export const people = (rows: CalendarRow[]) => [
  ...new Map(rows.map((r) => [r.employee_id, { id: r.employee_id, name: r.full_name }])).values(),
];

/** Units with `limit` or more people away (or asking to be) on the same working day. */
export function crowded(rows: CalendarRow[], days: string[], limit: number) {
  const out = new Map<string, { name: string; days: string[] }>();
  for (const day of days) {
    const units = new Map<string, { name: string; who: Set<string> }>();
    for (const r of onDay(rows, day)) {
      if (!r.department_id) continue;
      const unit = units.get(r.department_id) ?? { name: r.department ?? "", who: new Set() };
      unit.who.add(r.employee_id);
      units.set(r.department_id, unit);
    }
    for (const [id, unit] of units) {
      if (unit.who.size < limit) continue;
      const entry = out.get(id) ?? { name: unit.name, days: [] };
      entry.days.push(day);
      out.set(id, entry);
    }
  }
  return [...out.values()];
}

// Shift arithmetic for the absence form. The server computes what is stored.
export type Hours = [string, string][];
export const toMinutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
export const clock = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Working minutes lost between the shift's start and arrival, or between leaving and its end. */
export const lostMinutes = (hours: Hours, late: boolean, at: number) =>
  hours.reduce((n, [a, b]) => {
    const from = late ? toMinutes(a) : Math.max(toMinutes(a), at);
    const to = late ? Math.min(toMinutes(b), at) : toMinutes(b);
    return n + Math.max(0, to - from);
  }, 0);

/** The clock time that loses `gone` working minutes. */
export function timeFor(hours: Hours, late: boolean, gone: number): number {
  let left = gone;
  for (const [a, b] of late ? hours : [...hours].reverse()) {
    const size = toMinutes(b) - toMinutes(a);
    if (left <= size) return late ? toMinutes(a) + left : toMinutes(b) - left;
    left -= size;
  }
  const edge = late ? hours.at(-1)?.[1] : hours[0]?.[0];
  return toMinutes(edge ?? "00:00");
}

export const lasts = (m: number) =>
  [
    m >= 60 && t("{n} saat", { n: Math.floor(m / 60) }),
    m % 60 > 0 && t("{n} dakika", { n: m % 60 }),
  ]
    .filter(Boolean)
    .join(" ") || t("{n} dakika", { n: 0 });
