import { t } from "@motivera/ui/i18n";
export interface CalendarRow {
  employee_id: string;
  full_name: string;
  from_date: string;
  to_date: string;
  half: boolean;
  pending: boolean;
  /** Hours of an hourly leave, otherwise null. */
  start_time?: string | null;
  end_time?: string | null;
}
export interface DayMark {
  kind: "approved" | "pending" | "part";
  title: string;
}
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
      const part = r.start_time ? `${r.start_time}–${r.end_time}` : r.half ? t("Yarım gün") : "";
      const mark: DayMark = r.pending
        ? {
            kind: "pending",
            title: part
              ? t("Onay bekliyor · {part}", { part })
              : t("Onay bekliyor", undefined, "approval"),
          }
        : { kind: part ? "part" : "approved", title: part || t("İzinli") };
      const old = p.days[d - 1];
      // Several hourly leaves can share a day: the title lists them all.
      if (old?.kind === "approved") continue;
      p.days[d - 1] =
        old && mark.kind !== "approved"
          ? {
              kind: old.kind === "part" || mark.kind === "part" ? "part" : "pending",
              title: `${old.title}, ${mark.title}`,
            }
          : mark;
    }
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}
