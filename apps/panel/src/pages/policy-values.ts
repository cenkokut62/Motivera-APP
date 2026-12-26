import { t } from "@motivera/ui/i18n";
// Policy parameter values (doc §7, PR F2.2a): the same rules as private.check_policy_value, so the
// form can say what is wrong before the database does.

export type ParamType =
  "number" | "boolean" | "choice" | "multi_choice" | "role" | "range" | "date_range";

/** Answer kinds, in the words of the "add your own rule" guide (decision 2026-12-17). */
export const PARAM_TYPE_LABEL: Record<ParamType, { name: string; example: string }> = {
  number: { name: t("Sayı veya tutar"), example: t("90 gün, %50, 1.000 TL") },
  boolean: { name: t("Evet / Hayır"), example: t("Deneme süresi bitmeden istenebilir mi?") },
  choice: { name: t("Listeden bir seçenek"), example: t("Süre dolunca: İK veya Genel müdür") },
  multi_choice: {
    name: t("Listeden birkaç seçenek"),
    example: t("Belirsiz süreli, Belirli süreli"),
  },
  range: { name: t("Aralık"), example: t("Ayın 1–20 günleri") },
  date_range: { name: t("Tarih aralığı"), example: t("1 Haziran – 31 Ağustos") },
  role: { name: t("Rol"), example: t("İnsan Kaynakları") },
};

/** Where the value sits in a rule sentence; the guide shows it as [değer]. */
export const VALUE_SLOT = "{value}";
export const VALUE_SLOT_TEXT = t("[değer]");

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

// A formatted value goes into the sentences of the firm's policy, which is written in Turkish.
const RECORD_LOCALE = "tr-TR";
const num = new Intl.NumberFormat(RECORD_LOCALE, { maximumFractionDigits: 4 });
const day = new Intl.DateTimeFormat(RECORD_LOCALE, { dateStyle: "medium" });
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
      return v === true ? "Evet" : v === false ? "Hayır" : "—"; // i18n-stored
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
      return typeof v === "string" ? (roles.get(v) ?? "Silinmiş rol") : "—"; // i18n-stored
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
      return isNum(v) ? null : t("Bir sayı yazın");
    case "boolean":
      return typeof v === "boolean" ? null : t("Evet ya da Hayır seçin");
    case "choice":
      return typeof v === "string" && opts.includes(v) ? null : t("Bir seçenek seçin");
    case "multi_choice":
      return Array.isArray(v) && v.every((x) => typeof x === "string" && opts.includes(x))
        ? null
        : t("Seçenekler arasından seçin");
    case "role":
      return typeof v === "string" && v ? null : t("Bir rol seçin");
    case "range": {
      const r = v as { min?: unknown; max?: unknown } | null;
      if (!r || !isNum(r.min) || !isNum(r.max)) return t("En az ve en çok değerlerini yazın");
      return r.min <= r.max ? null : t("En az değer en çok değerden büyük olamaz");
    }
    case "date_range": {
      const r = v as { from?: unknown; to?: unknown } | null;
      if (!r || !isDate(r.from) || !isDate(r.to)) return t("Başlangıç ve bitiş tarihini seçin");
      return r.from <= r.to ? null : t("Başlangıç bitişten sonra olamaz");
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
