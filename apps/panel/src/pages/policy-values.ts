// Policy parameter values (doc §7, PR F2.2a): the same rules as private.check_policy_value, so the
// form can say what is wrong before the database does.

export type ParamType =
  "number" | "boolean" | "choice" | "multi_choice" | "role" | "range" | "date_range";

/** Answer kinds, in the words of the "add your own rule" guide (decision 2026-12-17). */
export const PARAM_TYPE_LABEL: Record<ParamType, { name: string; example: string }> = {
  number: { name: "Sayı veya tutar", example: "90 gün, %50, 1.000 TL" },
  boolean: { name: "Evet / Hayır", example: "Deneme süresi bitmeden istenebilir mi?" },
  choice: { name: "Listeden bir seçenek", example: "Süre dolunca: İK veya Genel müdür" },
  multi_choice: { name: "Listeden birkaç seçenek", example: "Belirsiz süreli, Belirli süreli" },
  range: { name: "Aralık", example: "Ayın 1–20 günleri" },
  date_range: { name: "Tarih aralığı", example: "1 Haziran – 31 Ağustos" },
  role: { name: "Rol", example: "İnsan Kaynakları" },
};

/** Where the value sits in a rule sentence; the guide shows it as [değer]. */
export const VALUE_SLOT = "{value}";
export const VALUE_SLOT_TEXT = "[değer]";

export type ParamValue = unknown;

export interface PolicyParameter {
  id: string;
  code: string;
  label: string;
  type: ParamType;
  unit: string | null;
  options: string[] | null;
  value: ParamValue;
  sort: number;
  topic: string | null;
  sentence: string | null;
  help: string | null;
  /** Display names of stored choice values, e.g. indefinite → "Belirsiz süreli". */
  option_labels: Record<string, string> | null;
  overrides: { organization_id: string; value: ParamValue }[];
}

/** The rule as a sentence split around its value: ["Bir avans en az ", " olabilir."]. */
export function sentenceParts(p: Pick<PolicyParameter, "label" | "sentence">): [string, string] {
  const s = p.sentence?.trim() || `${p.label}: ${VALUE_SLOT}`;
  const i = s.indexOf(VALUE_SLOT);
  if (i < 0) return [`${s} `, ""];
  return [s.slice(0, i), s.slice(i + VALUE_SLOT.length)];
}

/** The display name of a choice value. */
export const optionLabel = (p: Pick<PolicyParameter, "option_labels">, o: string) =>
  p.option_labels?.[o] ?? o;

const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 });
const day = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function withUnit(n: string, unit: string | null) {
  if (!unit) return n;
  return unit === "%" ? `%${n}` : `${n} ${unit}`;
}

/** Short display of a value: "%25", "10.000 TL", "1–20 ayın günü", "Evet". */
export function formatValue(
  p: Pick<PolicyParameter, "type" | "unit"> & Partial<Pick<PolicyParameter, "option_labels">>,
  v: ParamValue,
  roles: ReadonlyMap<string, string> = new Map(),
): string {
  switch (p.type) {
    case "number":
      return isNum(v) ? withUnit(num.format(v), p.unit) : "—";
    case "boolean":
      return v === true ? "Evet" : v === false ? "Hayır" : "—";
    case "choice":
      return typeof v === "string"
        ? optionLabel({ option_labels: p.option_labels ?? null }, v)
        : "—";
    case "multi_choice":
      return Array.isArray(v) && v.length
        ? (v as string[])
            .map((o) => optionLabel({ option_labels: p.option_labels ?? null }, o))
            .join(", ")
        : "—";
    case "role":
      return typeof v === "string" ? (roles.get(v) ?? "Silinmiş rol") : "—";
    case "range": {
      const r = v as { min?: unknown; max?: unknown } | null;
      return r && isNum(r.min) && isNum(r.max)
        ? withUnit(`${num.format(r.min)}–${num.format(r.max)}`, p.unit)
        : "—";
    }
    case "date_range": {
      const r = v as { from?: unknown; to?: unknown } | null;
      return r && isDate(r.from) && isDate(r.to)
        ? `${day.format(new Date(r.from))} – ${day.format(new Date(r.to))}`
        : "—";
    }
  }
}

/** Why a value does not fit, or null when it does. */
export function valueError(
  p: Pick<PolicyParameter, "type" | "options">,
  v: ParamValue,
): string | null {
  const opts = p.options ?? [];
  switch (p.type) {
    case "number":
      return isNum(v) ? null : "Bir sayı yazın";
    case "boolean":
      return typeof v === "boolean" ? null : "Evet ya da Hayır seçin";
    case "choice":
      return typeof v === "string" && opts.includes(v) ? null : "Bir seçenek seçin";
    case "multi_choice":
      return Array.isArray(v) && v.every((x) => typeof x === "string" && opts.includes(x))
        ? null
        : "Seçenekler arasından seçin";
    case "role":
      return typeof v === "string" && v ? null : "Bir rol seçin";
    case "range": {
      const r = v as { min?: unknown; max?: unknown } | null;
      if (!r || !isNum(r.min) || !isNum(r.max)) return "En az ve en çok değerlerini yazın";
      return r.min <= r.max ? null : "En az değer en çok değerden büyük olamaz";
    }
    case "date_range": {
      const r = v as { from?: unknown; to?: unknown } | null;
      if (!r || !isDate(r.from) || !isDate(r.to)) return "Başlangıç ve bitiş tarihini seçin";
      return r.from <= r.to ? null : "Başlangıç bitişten sonra olamaz";
    }
  }
}

/** A starting value for a newly chosen type. */
export function emptyValue(type: ParamType, options: string[]): ParamValue {
  switch (type) {
    case "number":
      return null;
    case "boolean":
      return true;
    case "choice":
      return options[0] ?? null;
    case "multi_choice":
      return [];
    case "role":
      return null;
    case "range":
      return { min: null, max: null };
    case "date_range":
      return { from: "", to: "" };
  }
}

export const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/** Next free code in the P-01 style of the reference policy. */
export function nextCode(codes: readonly string[]): string {
  const used = codes
    .map((c) => /^P-(\d+)$/.exec(c)?.[1])
    .filter(Boolean)
    .map(Number);
  return `P-${String((used.length ? Math.max(...used) : 0) + 1).padStart(2, "0")}`;
}
