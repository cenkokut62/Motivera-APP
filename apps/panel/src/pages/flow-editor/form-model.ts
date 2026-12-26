export interface FormFieldDef {
  key: string;
  label: string;
  type:
    | "text"
    | "number"
    | "money"
    | "date"
    | "date_range"
    | "list"
    | "person"
    | "file"
    | "consent"
    | "expense_lines";
  required?: boolean;
  options?: string[];
  /** expense_lines: offered currencies, the TL limit of one receipt per type, and whether a receipt is needed. */
  currencies?: string[];
  limits?: Record<string, unknown>;
  receipt_required?: boolean;
  min?: unknown;
  max?: unknown;
  show_if?: unknown;
  prefill?: string;
}

export interface FormDef {
  fields: FormFieldDef[];
  duplicate_minutes?: number;
  limit_per_hour?: number;
  reject_cooldown?: { count: number; hours: number };
}

/** What an expression can read of the form: an expense field gives its totals, not the field itself. */
export function inputKeys(form: FormDef | undefined): string[] {
  return (form?.fields ?? []).flatMap((f) =>
    f.type === "expense_lines"
      ? ["total", "over", "first_date", "last_date"].map((k) => `${f.key}.${k}`)
      : [f.key],
  );
}

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };

/** Field code from a label: "Tutar (TL)" -> "tutar_tl"; must match the database's ^[a-z][a-z0-9_]{0,31}$. */
export function slug(label: string): string {
  const s = label
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => TR[c]!)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_+$/g, "")
    .slice(0, 32);
  return s;
}

/** A code no other field uses: tutar, tutar_2, tutar_3 … */
export function uniqueKey(base: string, taken: string[]): string {
  const b = base || "alan";
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) {
    const k = `${b.slice(0, 29)}_${i}`;
    if (!taken.includes(k)) return k;
  }
}

// What a new field starts with is saved and read by employees, so it is Turkish in every panel language.
const STARTS_AS: Record<FormFieldDef["type"], string> = {
  // i18n-stored
  text: "Açıklama", // i18n-stored
  money: "Tutar", // i18n-stored
  number: "Sayı", // i18n-stored
  date: "Tarih", // i18n-stored
  date_range: "Tarihler", // i18n-stored
  list: "Tür", // i18n-stored
  person: "Kişi", // i18n-stored
  file: "Belge", // i18n-stored
  expense_lines: "Masraflar", // i18n-stored
  consent: "Okudum, onaylıyorum", // i18n-stored
};

export function newField(type: FormFieldDef["type"], taken: string[]): FormFieldDef {
  // i18n-stored
  const label = STARTS_AS[type];
  const key = uniqueKey(slug(label), taken);
  const f: FormFieldDef = { key, label, type, required: type !== "text" }; // i18n-stored
  if (type === "list") f.options = ["Birinci seçenek", "İkinci seçenek"]; // i18n-stored
  if (type === "expense_lines")
    Object.assign(f, { options: ["Yemek", "Ulaşım", "Konaklama"], currencies: ["TRY"] }); // i18n-stored
  return f;
}

export function nextOption(options: string[]): string {
  let i = options.length + 1;
  while (options.includes(`Seçenek ${i}`)) i++; // i18n-stored
  return `Seçenek ${i}`; // i18n-stored
}
