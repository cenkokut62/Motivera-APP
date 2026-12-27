import { norm } from "@motivera/ui";

export type ReportRow = Record<string, unknown>;
export type ColumnKind = "person" | "pick" | "text" | "date" | "number" | "month";
/** Chosen values per column: a list for names and choices, [from, to] for dates, months and numbers. */
export type Chosen = Record<string, string[]>;

export const isRange = (kind: ColumnKind) =>
  kind === "date" || kind === "month" || kind === "number";
const empty = (v: unknown) => v === null || v === undefined || v === "";

/** The day a value falls on here, as YYYY-MM-DD. */
export function dayOf(v: unknown): string {
  const s = String(v ?? "");
  if (s.length <= 10) return s;
  const d = new Date(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Rows that pass every chosen filter and contain the searched text, matched as the table does. */
export function filterRows(
  rows: ReportRow[],
  kinds: Record<string, ColumnKind>,
  chosen: Chosen,
  query: string,
  textOf: (row: ReportRow) => string,
): ReportRow[] {
  const q = norm(query.trim());
  const active = Object.entries(chosen).filter(([k, v]) => kinds[k] && v.some(Boolean));
  return rows.filter(
    (row) =>
      (!q || norm(textOf(row)).includes(q)) &&
      active.every(([key, values]) => {
        const kind = kinds[key]!;
        const value = row[key];
        if (!isRange(kind)) return values.includes(String(value ?? ""));
        if (empty(value)) return false;
        const [lo, hi] = values;
        if (kind === "number") {
          const n = Number(value);
          return !(lo && n < Number(lo)) && !(hi && n > Number(hi));
        }
        const day = dayOf(value).slice(0, kind === "month" ? 7 : 10);
        return !(lo && day < lo.slice(0, day.length)) && !(hi && day > hi.slice(0, day.length));
      }),
  );
}

/** Values of one column with how many rows have each, most frequent first. */
export function countBy(
  rows: ReportRow[],
  key: string,
  sum?: string,
): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = String(row[key] ?? "");
    if (value) counts.set(value, (counts.get(value) ?? 0) + (sum ? Number(row[sum] ?? 0) : 1));
  }
  return [...counts]
    .map(([value, count]) => ({ value, count: Math.round(count * 100) / 100 }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "tr"));
}
