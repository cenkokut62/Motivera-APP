import { turkishOf, t } from "@motivera/ui/i18n";
import {
  type CardData,
  type Ctx,
  type Form,
  type Key,
  type Spec,
  allSections,
  cardPayload,
  isRequired,
  probationEnd,
  toForm,
  validate,
} from "./employee-form";
import type { OrgData } from "./organization";

/** A cell as read-excel-file gives it. */
export type CellValue = string | number | boolean | Date | null | undefined;

// Set by the card itself, not by an import: a new card is active.
const EXCLUDE = new Set<Key>(["status", "leave_date", "leave_reason"]);

/** The card fields an import can fill, in card order; sensitive fields are entered on the card. */
export function importSpecs(org: OrgData): Spec[] {
  return allSections(org)
    .flatMap((s) => s.fields)
    .filter(
      (x) =>
        !EXCLUDE.has(x.key) &&
        !x.sensitive &&
        !(x.key === "salary_band_id" && !org.salaryBands.length) &&
        !(x.key === "cost_center_id" && !org.costCenters.length),
    );
}

const norm = (s: string) => s.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");

/** The items named `v` in the screen's language; failing that, by their Turkish wording. */
function named<T>(items: T[], label: (item: T) => string, v: string) {
  const shown = items.filter((x) => norm(label(x)) === v);
  return shown.length ? shown : items.filter((x) => turkishOf(label(x)).some((l) => norm(l) === v));
}

const turkishCountry = new Intl.DisplayNames(["tr-TR"], { type: "region" });

/** Column titles: the card label, "*" when every row needs it; a custom field clashing with a card label gets a suffix. */
export function importHeaders(org: OrgData, data: CardData) {
  const specs = importSpecs(org);
  const defaults = toForm(data);
  // A custom field must not share a built-in column's wording, in either language.
  const builtIn = new Set(
    specs.filter((x) => !x.custom).flatMap((x) => [x.label, ...turkishOf(x.label)].map(norm)),
  );
  return specs.map((x) => {
    const label = x.custom && builtIn.has(norm(x.label)) ? `${x.label} (ek alan)` : x.label;
    const required = isRequired(x, defaults) && !defaults[x.key];
    return { spec: x, title: required ? `${label} *` : label, label };
  });
}

/** Turkish mobile numbers in any common form to E.164; other countries need the +code. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  let e164: string;
  if (raw.trim().startsWith("+")) e164 = `+${digits}`;
  else if (digits.length === 10 && digits.startsWith("5")) e164 = `+90${digits}`;
  else if (digits.length === 11 && digits.startsWith("05")) e164 = `+90${digits.slice(1)}`;
  else if (digits.length === 12 && digits.startsWith("90")) e164 = `+${digits}`;
  else if (digits.startsWith("00")) e164 = `+${digits.slice(2)}`;
  else return null;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Excel date cell, GG.AA.YYYY or YYYY-AA-GG to YYYY-AA-GG. */
export function parseDate(cell: CellValue): string | null {
  // read-excel-file gives dates at UTC midnight.
  if (cell instanceof Date && !Number.isNaN(cell.getTime()))
    return `${cell.getUTCFullYear()}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())}`;
  const s = String(cell ?? "").trim();
  const tr = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const [y, m, d] = tr ? [tr[3], tr[2], tr[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return `${y}-${pad(Number(m))}-${pad(Number(d))}`;
}

const text = (cell: CellValue) =>
  cell instanceof Date ? (parseDate(cell) ?? "") : String(cell ?? "").trim();

/** One choice by its label or stored value; a position also by its name alone ("Satış Uzmanı"). */
function choose(options: [string, string][], raw: string): string | { error: string } {
  const v = norm(raw);
  let hits = options.filter(([key]) => norm(key) === v);
  if (!hits.length) hits = named(options, ([, label]) => label, v);
  if (!hits.length) hits = named(options, ([, label]) => label.split(" · ")[0]!, v);
  if (hits.length === 1) return hits[0]![0];
  return {
    error: hits.length
      ? t('"{raw}" birden çok kayda uyuyor', { raw })
      : t('"{raw}" listede yok', { raw }),
  };
}

/** A cell as the card form's text for this field, or why it cannot be. */
function convert(x: Spec, cell: CellValue, ctx: Ctx): string | { error: string } {
  const raw = text(cell);
  if (raw === "") return "";
  switch (x.kind) {
    case "date":
      return parseDate(cell) ?? { error: t("Tarih GG.AA.YYYY biçiminde olmalı") };
    case "number": {
      const n = typeof cell === "number" ? cell : Number(raw.replace(",", "."));
      return Number.isFinite(n) ? String(n) : { error: t("Sayı olmalı") };
    }
    case "phone":
      return normalizePhone(raw) ?? { error: t("Geçerli bir cep telefonu yazın") };
    // A country also by its code: "TR" or "Türkiye".
    case "country": {
      const options = x.options?.(ctx) ?? [];
      const code = options.find(([k]) => norm(turkishCountry.of(k) ?? "") === norm(raw))?.[0];
      return code ?? choose(options, raw);
    }
    case "select":
      return choose(x.options?.(ctx) ?? [], typeof cell === "boolean" ? String(cell) : raw);
    case "multi": {
      const out: string[] = [];
      for (const part of raw.split(/[,;]/).filter((p) => p.trim())) {
        const one = choose(x.options?.(ctx) ?? [], part);
        if (typeof one !== "string") return one;
        out.push(one);
      }
      return [...new Set(out)].join(",");
    }
    default:
      return x.max && raw.length > x.max
        ? { error: t("En çok {max} karakter", { max: x.max }) }
        : raw;
  }
}

export interface ImportRow {
  /** Row number in the sheet (1 = header). */
  line: number;
  name: string;
  form: Form;
  errors: string[];
  /** What the BFF gets for this row: the card's own payload of a new card. */
  payload: ReturnType<typeof cardPayload>;
}

export interface ParsedSheet {
  rows: ImportRow[];
  /** Required columns the sheet does not have. */
  missing: string[];
  /** Header cells that match no field; their values are ignored. */
  unknown: string[];
}

/**
 * The sheet's rows as new-card forms with the card's own checks, plus import-only ones: an
 * employee_no or phone already in the tenant or earlier in the file is an error (insert only).
 */
export function parseSheet(
  sheet: CellValue[][],
  data: CardData,
  taken: { employeeNos: Set<string> },
): ParsedSheet {
  const headers = importHeaders(data.org, data);
  const [head = [], ...body] = sheet;
  const columns = head.map((cell) => {
    const t = norm(text(cell).replace(/\s*\*$/, ""));
    return named(headers, (h) => h.label, t)[0];
  });
  const missing = headers
    .filter((h) => h.title.endsWith("*") && !columns.includes(h))
    .map((h) => h.label);
  const unknown = head
    .map(text)
    .filter((t, i) => t && !columns[i])
    .map(String);
  const specs = headers.map((h) => h.spec);
  const customSpecs = specs.filter((x) => x.custom);
  const seenNos = new Set<string>();
  const seenPhones = new Set<string>();
  const rows: ImportRow[] = [];

  body.forEach((cells, i) => {
    if (cells.every((c) => text(c) === "")) return;
    const form = { ...toForm(data) };
    const ctx: Ctx = { form, data, isNew: true };
    const errors: string[] = [];
    const fill = (selects: boolean) =>
      columns.forEach((h, col) => {
        if (!h || (h.spec.kind === "select" || h.spec.kind === "multi") !== selects) return;
        const v = convert(h.spec, cells[col], ctx);
        if (typeof v === "string") {
          if (v !== "" || !form[h.spec.key]) form[h.spec.key] = v;
        } else errors.push(`${h.label}: ${v.error}`);
      });
    // Plain values first: some choices depend on them (a location follows the position).
    fill(false);
    fill(true);
    if (!form.probation_end_date && form.hire_date)
      form.probation_end_date = probationEnd(form.hire_date, data.org.probationPeriod);
    const visible = (k: Key) => {
      const x = specs.find((s) => s.key === k);
      return !x?.show || x.show(ctx);
    };
    const found = validate(form, visible, customSpecs);
    for (const h of headers)
      if (found[h.spec.key] && !errors.some((e) => e.startsWith(`${h.label}:`)))
        errors.push(`${h.label}: ${found[h.spec.key]}`);
    const no = form.employee_no.trim();
    if (no && (taken.employeeNos.has(no) || seenNos.has(no)))
      errors.push(t("Sicil no: {no} zaten kullanılıyor", { no }));
    if (form.mobile_phone && seenPhones.has(form.mobile_phone))
      errors.push(t("Cep telefonu: dosyada başka bir satırda da var"));
    seenNos.add(no);
    if (form.mobile_phone) seenPhones.add(form.mobile_phone);
    rows.push({
      line: i + 2,
      name:
        [form.first_name, form.last_name].filter(Boolean).join(" ") ||
        t("Satır {x}", { x: String(i + 2) }),
      form,
      errors,
      payload: cardPayload(form, data.org, visible),
    });
  });
  return { rows, missing, unknown };
}
