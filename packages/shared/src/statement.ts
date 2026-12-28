/** Reading a bank statement in the browser. No bank's layout is assumed; amounts come out in kuruş. */

export type StatementCell = string | number | boolean | Date | null | undefined;

export interface StatementColumns {
  /** Index of the header row; data follows it. */
  header: number;
  date: number;
  description: number;
  amount: number;
  /** A "Borç/Alacak" mark beside an unsigned amount. */
  mark?: number;
}

export interface StatementLine {
  paid_on: string;
  amount: number;
  description: string;
  /** Transfer codes written in the description. */
  codes: string[];
}

const plain = (cell: StatementCell) =>
  String(cell ?? "")
    .toLocaleLowerCase("tr")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .trim();

/** "1.234,56", "1,234.56", "-5 TL" or a number cell. Null when it is not money. */
export function parseKurus(cell: StatementCell): number | null {
  if (typeof cell === "number") return Math.round(cell * 100);
  let text = String(cell ?? "").replace(/\s|₺|TL|TRY/gi, "");
  const negative = /^-|-$|^\(.*\)$/.test(text);
  text = text.replace(/^[+\-(]|[-)]$/g, "");
  if (!/^\d[\d.,]*$/.test(text)) return null;
  // The last separator is the decimal one when one or two digits follow it.
  const [, whole = text, fraction = ""] = /^(.*)[.,](\d{1,2})$/.exec(text) ?? [];
  const kurus = Number(whole.replace(/[.,]/g, "")) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -kurus : kurus;
}

/** yyyy-mm-dd from a date cell (read as UTC) or "25.12.2026 14:00", "25/12/2026", "2026-12-25". */
export function parseStatementDay(cell: StatementCell): string | null {
  if (cell instanceof Date)
    return Number.isNaN(cell.getTime()) ? null : cell.toISOString().slice(0, 10);
  const text = String(cell ?? "").trim();
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(text);
  const [y, m, d] = local
    ? [local[3]!, local[2]!, local[1]!]
    : (/^(\d{4})-(\d{2})-(\d{2})/.exec(text)?.slice(1) ?? []);
  if (!y || !m || !d || +m < 1 || +m > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

/** The header row, wherever it starts. Null when the columns cannot be told. */
export function findColumns(rows: StatementCell[][]): StatementColumns | null {
  for (let header = 0; header < Math.min(rows.length, 40); header++) {
    const names = Array.from(rows[header]!, plain);
    const find = (test: (name: string) => boolean) => names.findIndex(test);
    const date = find((n) => n.includes("tarih"));
    const description = find((n) => n.includes("aciklama") || n.includes("description"));
    const mark = find(
      (n) => (n.includes("borc") && n.includes("alacak")) || n === "b/a" || n === "a/b",
    );
    const credit = find((n) => n.includes("alacak") && !n.includes("borc"));
    const amount = credit >= 0 ? credit : find((n) => n.includes("tutar"));
    if (date >= 0 && description >= 0 && amount >= 0)
      return { header, date, description, amount, ...(mark >= 0 && { mark }) };
  }
  return null;
}

/** Codes look like MTR-2026-8517; banks often drop the hyphens. */
export const transferCodes = (text: string) => [
  ...new Set(
    Array.from(
      text.matchAll(/MTR[\s\-_./]*(\d{4})[\s\-_./]*(\d{4,5})(?!\d)/gi),
      (m) => `MTR-${m[1]}-${m[2]}`,
    ),
  ),
];

/** Whether the file tells incoming from outgoing: a mark, a credit column or any negative amount. */
export function hasDirection(rows: StatementCell[][], cols: StatementColumns) {
  const name = plain(rows[cols.header]?.[cols.amount]);
  return (
    cols.mark !== undefined ||
    name.includes("alacak") ||
    rows.slice(cols.header + 1).some((row) => (parseKurus(row[cols.amount]) ?? 0) < 0)
  );
}

/** Incoming money only. */
export function readStatement(rows: StatementCell[][], cols: StatementColumns): StatementLine[] {
  return rows.slice(cols.header + 1).flatMap((row) => {
    const paid_on = parseStatementDay(row[cols.date]);
    const amount = parseKurus(row[cols.amount]);
    if (!paid_on || !amount || amount < 0) return [];
    if (cols.mark !== undefined && !/^(a|\+)/.test(plain(row[cols.mark]))) return [];
    const description = String(row[cols.description] ?? "").trim();
    return [{ paid_on, amount, description, codes: transferCodes(description) }];
  });
}

/** What is sent to be stored: no description. Identical lines are numbered. */
export function statementEntries(lines: (StatementLine & { code: string })[]) {
  const seen = new Map<string, number>();
  return lines.map(({ code, paid_on, amount }) => {
    const key = `${code}|${paid_on}|${amount}`;
    const seq = (seen.get(key) ?? 0) + 1;
    seen.set(key, seq);
    return { code, paid_on, amount, seq };
  });
}
