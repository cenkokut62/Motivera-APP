/** One CSV cell. Cells that start like a formula get a leading quote so spreadsheets do not run them. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  // A plain negative number is not a formula.
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Semicolon separated with a BOM: opens correctly in Turkish Excel. */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(";"));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(name: string, header: string[], rows: unknown[][]) {
  const url = URL.createObjectURL(
    new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
