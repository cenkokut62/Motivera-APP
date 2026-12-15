// Payroll and bank data checks (doc §6). The database runs the same checks again
// (private.valid_national_id, private.valid_iban).

/** T.C. kimlik numarası: 11 digits, no leading zero, two check digits. */
export function isValidNationalId(v: string): boolean {
  if (!/^[1-9][0-9]{10}$/.test(v)) return false;
  const d = [...v].map(Number);
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  if ((((odd * 7 - even) % 10) + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

/** Spaces out, upper case: the form the database stores. */
export const normalizeIban = (v: string) => v.replace(/\s/g, "").toUpperCase();

/** Turkish IBAN (TR + 24 digits), ISO 13616 mod 97. */
export function isValidIban(v: string): boolean {
  const iban = normalizeIban(v);
  if (!/^TR[0-9]{24}$/.test(iban)) return false;
  const digits = `${iban.slice(4)}2927${iban.slice(2, 4)}`;
  let rest = 0;
  for (const c of digits) rest = (rest * 10 + Number(c)) % 97;
  return rest === 1;
}

export const PAY_TYPES = {
  monthly: "Aylık",
  hourly: "Saatlik",
  monthly_bonus: "Aylık, prim dahil",
} as const;
export type PayType = keyof typeof PAY_TYPES;

// shortcut: common banks only; an unknown code shows as "Banka kodu …". Extend from the BDDK list when needed.
export const BANK_NAMES: Record<string, string> = {
  "00010": "Ziraat Bankası",
  "00012": "Halkbank",
  "00015": "VakıfBank",
  "00032": "TEB",
  "00046": "Akbank",
  "00062": "Garanti BBVA",
  "00064": "İş Bankası",
  "00067": "Yapı Kredi",
  "00099": "ING",
  "00111": "QNB",
  "00134": "DenizBank",
  "00205": "Kuveyt Türk",
  "00206": "Türkiye Finans",
};

export const bankName = (code: string) => BANK_NAMES[code] ?? `Banka kodu ${code}`;
