export interface FormFieldDef {
  key: string;
  label: string;
  type:
    "text" | "number" | "money" | "date" | "date_range" | "list" | "person" | "file" | "consent";
  required?: boolean;
  options?: string[];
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
