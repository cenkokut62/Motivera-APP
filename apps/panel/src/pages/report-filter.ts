export type ReportRow = Record<string, unknown>;

const lower = (v: unknown) => String(v ?? "").toLocaleLowerCase("tr");
/** The person of a row: the employee, or the holder in the asset report. */
const person = (r: ReportRow) => `${lower(r.full_name ?? r.holder_name)} ${lower(r.employee_no)}`;

/** Departments that occur in the rows, in Turkish order. */
export function departmentsOf(rows: ReportRow[]): string[] {
  return [...new Set(rows.map((r) => String(r.department ?? "")).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "tr"),
  );
}

/** Rows of one department ("" = all) whose person's name or number contains the text. */
export function filterReport(rows: ReportRow[], department: string, text: string): ReportRow[] {
  const q = lower(text).trim();
  return rows.filter(
    (r) => (!department || r.department === department) && (!q || person(r).includes(q)),
  );
}
