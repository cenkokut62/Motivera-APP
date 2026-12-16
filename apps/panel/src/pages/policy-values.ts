// Policy parameter values (doc §7, PR F2.2a): the same rules as private.check_policy_value, so the
// form can say what is wrong before the database does.

export type ParamType =
  "number" | "boolean" | "choice" | "multi_choice" | "role" | "range" | "date_range";

export const PARAM_TYPE_LABEL: Record<ParamType, string> = {
  number: "Sayı (gün, saat, yüzde, tutar…)",
  boolean: "Evet / Hayır",
  choice: "Seçim",
  multi_choice: "Çoklu seçim",
  role: "Rol",
  range: "Aralık",
  date_range: "Tarih aralığı",
};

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
  overrides: { organization_id: string; value: ParamValue }[];
}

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
  p: Pick<PolicyParameter, "type" | "unit">,
  v: ParamValue,
  roles: ReadonlyMap<string, string> = new Map(),
): string {
  switch (p.type) {
    case "number":
      return isNum(v) ? withUnit(num.format(v), p.unit) : "—";
    case "boolean":
      return v === true ? "Evet" : v === false ? "Hayır" : "—";
    case "choice":
      return typeof v === "string" ? v : "—";
    case "multi_choice":
      return Array.isArray(v) && v.length ? v.join(", ") : "—";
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
