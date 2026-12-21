export interface CalendarRow {
  employee_id: string;
  full_name: string;
  from_date: string;
  to_date: string;
  half: boolean;
  pending: boolean;
}
export type DayMark = "approved" | "pending" | "half";
export interface PersonRow {
  id: string;
  name: string;
  /** Mark per day of the month, index 0 = the 1st. */
  days: (DayMark | null)[];
}

export function monthRange(year: number, month: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const last = new Date(year, month + 1, 0).getDate();
  return {
    from: `${year}-${pad(month + 1)}-01`,
    to: `${year}-${pad(month + 1)}-${pad(last)}`,
    last,
  };
}

/** One row per person, one mark per day; an approved leave wins over a waiting one on the same day. */
export function buildRows(rows: CalendarRow[], year: number, month: number): PersonRow[] {
  const { from, last } = monthRange(year, month);
  const by = new Map<string, PersonRow>();
  for (const r of rows) {
    const p = by.get(r.employee_id) ?? {
      id: r.employee_id,
      name: r.full_name,
      days: Array<DayMark | null>(last).fill(null),
    };
    by.set(r.employee_id, p);
    for (let d = 1; d <= last; d++) {
      const iso = from.slice(0, 8) + String(d).padStart(2, "0");
      if (iso < r.from_date || iso > r.to_date) continue;
      const mark: DayMark = r.pending ? "pending" : r.half ? "half" : "approved";
      if (p.days[d - 1] !== "approved") p.days[d - 1] = mark;
    }
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}
