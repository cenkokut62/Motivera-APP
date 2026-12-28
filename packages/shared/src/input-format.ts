// Money and IBAN as typed on screen. The value forms keep is canonical ("1250.5",
// "TR…" without spaces); only the text in the box is formatted.

/** "45.000,50", "45.000" or "45000.50" → number; empty → null, unreadable → NaN. */
export function parseMoney(v: string): number | null {
  const t = v.trim().replace(/\s/g, "");
  if (!t) return null;
  // Turkish typing: a comma is the decimal mark, and dots before groups of three are thousands.
  const n = Number(
    t.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t,
  );
  return Number.isFinite(n) ? n : Number.NaN;
}

const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Keystrokes → Turkish text: dots group thousands, one comma, at most two decimals. */
export function typeMoney(raw: string) {
  const [head = "", ...tail] = raw.replace(/[^\d,]/g, "").split(",");
  const int = head.replace(/^0+(?=\d)/, "");
  if (!tail.length) return grouped(int);
  return `${grouped(int || "0")},${tail.join("").slice(0, 2)}`;
}

/** The text in the box → the canonical value: "1.250,5" → "1250.5", empty → "". */
export const moneyValue = (text: string) =>
  text ? String(Number(text.replace(/\./g, "").replace(",", "."))) : "";

/** A stored value → the text shown when nobody is typing: 1250.5 → "1.250,50". */
export function moneyText(value: string | number | null | undefined) {
  if (value === "" || value == null || !Number.isFinite(Number(value))) return "";
  return Number(value).toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "TR330006100519786457841326" → "TR33 0006 1005 1978 6457 8413 26". */
export const formatIban = (v: string) =>
  v
    .replace(/\s/g, "")
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, "$1 ");

/** The server's masked IBAN, redrawn in the same groups from its last four digits. */
export const maskedIban = (masked: string) => formatIban(`TR${"*".repeat(20)}${masked.slice(-4)}`);

/** Keystrokes → the IBAN value: "TR" and at most 24 digits, "" while there is no digit. */
export function typeIban(raw: string) {
  const digits = raw.trim().replace(/^tr/i, "").replace(/\D/g, "").slice(0, 24);
  return digits && `TR${digits}`;
}
