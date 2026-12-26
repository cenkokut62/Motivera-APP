// What a flow knows, by human name: the form's fields, what earlier steps collected, and what can still be
// collected (doc §8.1). Names come from where a value is read; only a name the user typed is stored.
import { asShown, msg, t } from "@motivera/ui/i18n";
import { CONTRACT, EDUCATION, GENDER, MARITAL, STATUS, WORK_MODE } from "../employee-form";
import {
  type ExprContext,
  type FlowValue,
  type Rule,
  type ValueKind,
  describe,
  findRule,
  parse,
  refsIn,
  ruleValue,
} from "./expr";
import { type FlowDef, type FlowNode, dominates, insertBefore, newNodeId } from "./flow-model";
import type { FormDef } from "./form-model";

type Obj = Record<string, unknown>;
type Named = { id: string; name: string };

export interface Lookups {
  roles: Named[];
  positions: Named[];
  people: Named[];
  departments: Named[];
  locations: Named[];
  organizations: Named[];
  /** Flows another flow may call: published and started by hand. */
  flows?: Named[];
  /** Webhook addresses the owner added. */
  endpoints?: Named[];
  /** Read sources the firm's package does not have. */
  closed: string[];
  /** The firm's own card fields; absent where no lookups were loaded. */
  custom?: CustomField[];
}
type ListKey = Exclude<keyof Lookups, "closed" | "flows" | "endpoints" | "custom">;
export const NO_LOOKUPS: Lookups = {
  roles: [],
  positions: [],
  people: [],
  departments: [],
  locations: [],
  organizations: [],
  closed: [],
  custom: [],
};

export interface AskField {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "bool";
  required?: boolean;
}

interface FieldInfo {
  label: string;
  kind: ValueKind;
  unit?: string;
  options?: [string, string][];
  /** Choices that come from the firm's own lists. */
  from?: ListKey;
  /** Has no control to compare it with; only named. */
  hidden?: boolean;
}
const opts = (o: Record<string, string>) => Object.entries(o);

export interface CustomField {
  id: string;
  label: string;
  kind: string;
  options: string[] | null;
}

const CUSTOM_KIND: Record<string, ValueKind> = {
  text: "text",
  number: "number",
  date: "date",
  boolean: "bool",
  select: "choice",
  multi: "multi",
  person: "choice",
};

/** The readable fields, the firm's own included. */
export function readFields(lookups: Lookups): Record<string, Record<string, FieldInfo>> {
  const own = (lookups.custom ?? []).flatMap((f): [string, FieldInfo][] => {
    const kind = CUSTOM_KIND[f.kind];
    if (!kind) return [];
    const info: FieldInfo = { label: f.label, kind };
    if (f.kind === "select" || f.kind === "multi")
      info.options = (f.options ?? []).map((o) => [o, o]);
    if (f.kind === "person") info.from = "people";
    return [[f.id, info]];
  });
  return { ...READ_FIELDS, custom: Object.fromEntries(own) };
}

// Mirrors private.flow_read_fields (database): the readable fields per source.
export const READ_FIELDS: Record<string, Record<string, FieldInfo>> = {
  employee: {
    contract_type: { label: msg("Sözleşme türü"), kind: "choice", options: opts(CONTRACT) },
    hire_date: { label: msg("İşe giriş tarihi"), kind: "date" },
    probation_end_date: { label: msg("Deneme süresi bitişi"), kind: "date" },
    contract_end_date: { label: msg("Sözleşme bitişi"), kind: "date" },
    group_seniority_date: { label: msg("Grup kıdem başlangıcı"), kind: "date" },
    department_id: { label: msg("Departman"), kind: "choice", from: "departments" },
    position_id: { label: msg("Pozisyon"), kind: "choice", from: "positions" },
    location_id: { label: msg("Lokasyon"), kind: "choice", from: "locations" },
    organization_id: { label: msg("Şirket / şube"), kind: "choice", from: "organizations" },
    work_mode: { label: msg("Çalışma şekli"), kind: "choice", options: opts(WORK_MODE) },
    status: {
      label: msg("Çalışma durumu"),
      kind: "choice",
      options: Object.entries(STATUS).map(([k, s]) => [k, s.label]),
    },
    manager_employee_id: { label: msg("Yöneticisi"), kind: "choice", from: "people" },
    deputy_employee_id: { label: msg("Vekili"), kind: "choice", from: "people" },
    first_name: { label: msg("Adı|first"), kind: "text" },
    last_name: { label: msg("Soyadı"), kind: "text" },
    employee_no: { label: msg("Sicil no"), kind: "text" },
    title: { label: msg("Unvan"), kind: "text" },
    education_level: { label: msg("Eğitim durumu"), kind: "choice", options: opts(EDUCATION) },
    birth_date: { label: msg("Doğum tarihi"), kind: "date" },
    gender: { label: msg("Cinsiyet"), kind: "choice", options: opts(GENDER) },
    marital_status: { label: msg("Medeni durum"), kind: "choice", options: opts(MARITAL) },
    children_count: { label: msg("Çocuk sayısı"), kind: "number" },
    nationality: { label: msg("Uyruk"), kind: "text" },
    city: { label: msg("İl"), kind: "text" },
    retired: { label: msg("Emekli"), kind: "bool" },
    leave_date: { label: msg("Ayrılış tarihi"), kind: "date" },
    licence_expiry_date: { label: msg("Ehliyet geçerlilik bitişi"), kind: "date" },
    osh_training_date: { label: msg("İSG eğitimi tarihi"), kind: "date" },
    leave_reason: { label: msg("SGK çıkış kodu"), kind: "text", hidden: true },
    team_id: { label: msg("Ekip"), kind: "text", hidden: true },
    salary_band_id: { label: msg("Ücret bandı"), kind: "text", hidden: true },
    cost_center_id: { label: msg("Masraf merkezi"), kind: "text", hidden: true },
    driving_licences: { label: msg("Ehliyet sınıfları"), kind: "text", hidden: true },
  },
  salary: {
    net: { label: msg("Net maaş"), kind: "money" },
    gross: { label: msg("Brüt maaş"), kind: "money" },
    currency: { label: msg("Maaşın para birimi"), kind: "text", hidden: true },
    pay_type: { label: msg("Ücret türü"), kind: "text", hidden: true },
    valid_from: { label: msg("Maaşın geçerlilik başlangıcı"), kind: "date" },
  },
  discipline: {
    count: { label: msg("Disiplin cezası sayısı"), kind: "number" },
    last_issued_on: { label: msg("Son disiplin cezasının tarihi"), kind: "date" },
  },
  runs: {
    count: { label: msg("Bu türdeki talep sayısı"), kind: "number" },
    last_started_at: { label: msg("Bu türdeki son talebin tarihi"), kind: "date", hidden: true },
  },
  leave: {
    balance: { label: msg("Kalan izin"), kind: "number", unit: "gün" }, // i18n-stored
    pending: { label: msg("Onay bekleyen izin"), kind: "number", unit: "gün" }, // i18n-stored
    days: { label: msg("İstenen iş günü"), kind: "number", unit: "gün" }, // i18n-stored
    single: { label: msg("Tek bir gün istendi"), kind: "bool" },
    overlap: { label: msg("Aynı tarihlerdeki başka talep sayısı"), kind: "number" },
    span: { label: msg("İstenen takvim günü"), kind: "number", unit: "gün" }, // i18n-stored
    hours: { label: msg("İstenen çalışma saati"), kind: "number", unit: "saat" },
    month_hours: { label: msg("Bu ay daha önce istenen saat"), kind: "number", unit: "saat" },
  },
  advance: {
    open: { label: msg("Kapanmamış avans sayısı"), kind: "number" },
  },
  expense: {
    over: { label: msg("Bölümün masraf bütçesi aşıldı"), kind: "bool" },
    budget: { label: msg("Bölümün aylık masraf bütçesi"), kind: "money" },
    spent: { label: msg("Bölümün bu ay kullandığı masraf"), kind: "money" },
  },
};
export const SOURCE_LABEL: Record<string, string> = {
  employee: t("Personel kartı"),
  salary: t("Maaş"),
  discipline: t("Disiplin kayıtları"),
  runs: t("Önceki talepler"),
  leave: t("İzin durumu"),
  expense: t("Masraf bütçesi"),
  advance: t("Açık avans"),
  custom: t("Ek alanlar"),
};
/** What a reading step is called on the canvas. */
export const SOURCE_TITLE: Record<string, string> = {
  custom: t("Ek alanlara bak"),
  employee: t("Personel kartına bak"),
  salary: t("Maaşa bak"),
  discipline: t("Disiplin kayıtlarına bak"),
  runs: t("Önceki taleplere bak"),
  leave: t("İzin durumunu hesapla"),
  expense: t("Masraf bütçesine bak"),
  advance: t("Açık avansa bak"),
};
const FORM = t("Talep formu");
const COMPUTED = t("Hesaplananlar");

const EXPENSE_PARTS: Record<string, Omit<FlowValue, "ref" | "group">> = {
  total: { label: msg("toplam tutar"), kind: "money" },
  over: { label: msg("limiti aşan fiş sayısı"), kind: "number" },
  first_date: { label: msg("en eski harcama tarihi"), kind: "date" },
  last_date: { label: msg("en yeni harcama tarihi"), kind: "date" },
};
const FIELD_KIND: Record<string, ValueKind> = {
  number: "number",
  money: "money",
  date: "date",
  list: "choice",
  person: "choice",
  consent: "bool",
};

/** What the form gives, with a date range as its two ends. */
/** Card details a flow may send or print. No pay, bank, identity or special data (doc §8.1). */
const CARD_DATA: [string, string][] = [
  ["ad_soyad", t("Ad soyad")],
  ["sicil_no", t("Sicil no")],
  ["unvan", t("Unvan")],
  ["pozisyon", t("Pozisyon")],
  ["departman", t("Departman")],
  ["yonetici", t("Yönetici")],
  ["is_eposta", t("İş e-postası")],
  ["ise_giris", t("İşe giriş tarihi")],
  ["calisma_sekli", t("Çalışma şekli")],
  ["sozlesme_bitis", t("Sözleşme bitişi")],
  ["deneme_bitis", t("Deneme süresi bitişi")],
  ["bugun", t("Bugünün tarihi")],
];

/** What the webhook and document steps can carry, mirroring private.flow_key_allowed. */
export function dataKeys(def: FlowDef): [string, string][] {
  const nodes = Object.values(def.nodes);
  const written = new Set(
    nodes.flatMap((n) =>
      Object.keys(
        ((n.type === "compute" ? n.assign : n.type === "read" ? n.fields : null) ?? {}) as Obj,
      ),
    ),
  );
  return [
    ...CARD_DATA,
    ...((def.form as FormDef | undefined)?.fields ?? [])
      .filter((f) => !["file", "expense_lines", "person"].includes(f.type))
      .map((f): [string, string] => [`form.${f.key}`, f.label || t("Adsız alan")]),
    ...nodes
      .filter((n) => n.type === "ask")
      .flatMap((n) => (n.fields as AskField[] | undefined) ?? [])
      .filter((f) => !written.has(f.key))
      .map((f): [string, string] => [`yanit.${f.key}`, f.label || t("Adsız soru")]),
  ];
}

export function formValues(form: FormDef | undefined, lookups: Lookups = NO_LOOKUPS): FlowValue[] {
  return (form?.fields ?? []).flatMap((f): FlowValue[] => {
    const ref = `input.${f.key}`;
    const label = f.label || t("Adsız alan");
    if (f.type === "expense_lines")
      return Object.entries(EXPENSE_PARTS).map(([k, p]) => ({
        ...p,
        ref: `${ref}.${k}`,
        label: `${label}: ${t(p.label)}`,
        group: FORM,
      }));
    if (f.type === "date_range")
      return [
        {
          ref: `${ref}.from`,
          label: t("{field} (başlangıç)", { field: label }),
          kind: "date",
          group: FORM,
        },
        {
          ref: `${ref}.to`,
          label: t("{field} (bitiş)", { field: label }),
          kind: "date",
          group: FORM,
        },
      ];
    return [
      {
        ref,
        label,
        kind: FIELD_KIND[f.type] ?? "text",
        options:
          f.type === "list"
            ? (f.options ?? []).map((o) => [o, o])
            : f.type === "person"
              ? lookups.people.map((p) => [p.id, p.name])
              : undefined,
        group: FORM,
      },
    ];
  });
}

/** Our field names as shown; "word|context" keeps homonyms apart. */
export function fieldLabel(marked: string) {
  const [key, context] = marked.split("|");
  return t(key!, undefined, context);
}

function fieldValue(source: string, field: string, lookups: Lookups): Omit<FlowValue, "ref"> {
  const f = readFields(lookups)[source]?.[field];
  // The firm's own names are shown as typed; only ours are translated.
  const own = source === "custom";
  return {
    label: f ? (own ? f.label : fieldLabel(f.label)) : t("Bilinmeyen bilgi"),
    kind: f?.kind ?? "text",
    unit: f?.unit,
    options: f?.from
      ? lookups[f.from].map((x) => [x.id, x.name])
      : own
        ? f?.options
        : f?.options?.map(([k, v]) => [k, asShown(v)]),
    group: SOURCE_LABEL[source] ?? t("Diğer"),
  };
}

/** "son 12 ay"; both lists of facts must word it alike, since equal labels mean the same fact. */
const lastPeriod = (source: string, n: number) =>
  source === "discipline" ? t("son {count} ay", { count: n }) : t("son {count} gün", { count: n });
const withPeriod = (label: string, period: string) => t("{label} ({period})", { label, period });

/** "son 12 ay": how far back a step looks, whether typed or taken from the policy. */
function since(node: FlowNode, ctx: Pick<ExprContext, "rules" | "roles">): string {
  const v = node.source === "discipline" ? node.since_months : node.since_days;
  if (v === undefined || v === null) return "";
  if (typeof v === "number") return lastPeriod(String(node.source), v);
  const code = (v as { param?: string }).param;
  const r = code ? findRule(code, { values: [], ...ctx }) : undefined;
  return r
    ? t("son {value}", { value: ruleValue(r, { values: [], ...ctx }) })
    : t("yönetmelikteki süre");
}
const RUN_LABEL: Record<string, string> = {
  approved: msg("Onaylanan önceki talep sayısı"),
  rejected: msg("Reddedilen önceki talep sayısı"),
};

/** Names of everything the flow already has, wherever it is collected. */
export function namesOf(def: FlowDef, rules: Rule[], lookups: Lookups = NO_LOOKUPS): ExprContext {
  const names = def.editor?.names ?? {};
  const roles = new Map(lookups.roles.map((r) => [r.id, r.name]));
  const form = def.form as FormDef | undefined;
  const values = formValues(form, lookups);
  for (const f of form?.fields ?? [])
    if (f.type === "date_range")
      values.push({ ref: `input.${f.key}`, label: f.label, kind: "text", group: FORM });
  const add = (v: FlowValue) => {
    if (!values.some((x) => x.ref === v.ref)) values.push({ ...v, label: names[v.ref] ?? v.label });
  };
  for (const n of Object.values(def.nodes)) {
    if (n.type !== "read") continue;
    const source = String(n.source);
    const period = since(n, { rules, roles });
    for (const [key, field] of Object.entries((n.fields as Record<string, string>) ?? {})) {
      const v = fieldValue(source, field, lookups);
      const counted =
        source === "runs" && field === "count" ? RUN_LABEL[String(n.outcome)] : undefined;
      const label = counted ? t(counted) : v.label;
      add({
        ...v,
        ref: `${source === "salary" ? "secret" : "vars"}.${key}`,
        label: period ? withPeriod(label, period) : label,
      });
    }
  }
  for (const n of Object.values(def.nodes)) {
    if (n.type === "ask")
      for (const f of (n.fields as AskField[] | undefined) ?? [])
        add({
          ref: `vars.${f.key}`,
          label: f.label || t("Adsız soru"),
          kind: f.type,
          group: t("İstenen bilgiler"),
        });
    if (n.type === "subflow")
      add({
        ref: "vars.sub_outcome",
        label: t("Çalıştırılan akışın sonucu"),
        kind: "choice",
        options: [
          ["approved", t("Onaylandı")],
          ["rejected", t("Reddedildi")],
          ["completed", t("Tamamlandı")],
        ],
        group: t("Diğer"),
      });
  }
  const ctx = { values, rules, roles };
  // A calculation is named by what it calculates; one may use another, so later passes see earlier names.
  const calcs = Object.values(def.nodes).flatMap((n) =>
    n.type === "compute" ? Object.entries((n.assign as Obj) ?? {}) : [],
  );
  for (let pass = 0; pass < 2; pass++)
    for (const [key, x] of calcs) {
      const known = [...refsIn(x)].every((r) => values.some((v) => v.ref === r));
      if (known || pass === 1)
        add({
          ref: `vars.${key}`,
          label: describe(x, ctx),
          kind: parse(x) && typeof x === "object" && !isRef(x) ? "bool" : "number",
          group: COMPUTED,
        });
    }
  add({
    ref: "vars.exception_reason",
    label: t("İstisna gerekçesi"),
    kind: "text",
    group: t("Diğer"),
  });
  return ctx;
}
const isRef = (x: unknown) => !!x && typeof x === "object" && ("var" in x || "param" in x);

/* ---------- what a step can use ---------- */

interface Producer {
  node: string;
  source: string;
  field: string;
}
/** Which step gives a value. */
function producers(def: FlowDef): Map<string, Producer[]> {
  const out = new Map<string, Producer[]>();
  for (const [id, n] of Object.entries(def.nodes)) {
    const keys: [string, string][] =
      n.type === "read"
        ? Object.entries((n.fields as Record<string, string>) ?? {})
        : n.type === "compute"
          ? Object.keys((n.assign as Obj) ?? {}).map((k) => [k, ""])
          : [];
    if (n.type === "ask")
      for (const f of (n.fields as AskField[] | undefined) ?? []) keys.push([f.key, ""]);
    if (n.type === "subflow") keys.push(["sub_outcome", ""]);
    for (const [key, field] of keys) {
      const ref = `${n.source === "salary" ? "secret" : "vars"}.${key}`;
      const p = { node: id, source: n.type === "read" ? String(n.source) : "", field };
      out.set(ref, [...(out.get(ref) ?? []), p]);
    }
  }
  return out;
}

/** Salary is dropped whenever the flow waits, so it must be read right before it is used. */
function stillThere(def: FlowDef, reader: string, user: string): boolean {
  if (!dominates(def, reader, user)) return false;
  if (def.nodes[reader]?.source !== "salary") return true;
  let at = def.nodes[reader]?.next;
  for (let i = 0; i < 200 && typeof at === "string"; i++) {
    if (at === user) return true;
    const n = def.nodes[at];
    if (n?.type !== "read" && n?.type !== "compute") return false;
    at = n.next;
  }
  return false;
}

/** Whether a value is known when the given step runs. */
export function isKnown(def: FlowDef, ref: string, user: string): boolean {
  if (ref.startsWith("input.") || ref === "vars.exception_reason" || ref === "vars.violations")
    return true;
  return (producers(def).get(ref) ?? []).some((p) => stillThere(def, p.node, user));
}

const FACT = /^fact:(\w+)\.([\w-]+)(?::(\d+))?$/;
const PERIODS: Record<string, number[]> = { discipline: [6, 12], runs: [30, 60, 365] };

/** Facts the editor can collect by itself when a rule needs them. */
export function facts(def: FlowDef, lookups: Lookups): FlowValue[] {
  const fields = (def.form as FormDef | undefined)?.fields ?? [];
  const fields_ = readFields(lookups);
  const sources = Object.keys(fields_).filter(
    (s) =>
      (s !== "leave" || fields.some((f) => f.type === "date_range")) &&
      (s !== "expense" || fields.some((f) => f.type === "expense_lines")) &&
      !lookups.closed.includes(s),
  );
  return sources.flatMap((source) =>
    Object.entries(fields_[source]!).flatMap(([field, f]): FlowValue[] => {
      if (f.hidden || field === "hours" || field === "month_hours") return [];
      const v = fieldValue(source, field, lookups);
      if (v.kind === "choice" && !v.options?.length) return [];
      return PERIODS[source]
        ? PERIODS[source].map((n) => ({
            ...v,
            ref: `fact:${source}.${field}:${n}`,
            label: withPeriod(
              source === "runs" ? t(RUN_LABEL.approved!) : v.label,
              lastPeriod(source, n),
            ),
          }))
        : [{ ...v, ref: `fact:${source}.${field}` }];
    }),
  );
}

/** Everything a step can compare: what is already known there, then what can be collected for it. */
export function pickable(
  def: FlowDef,
  user: string,
  names: ExprContext,
  lookups: Lookups,
): FlowValue[] {
  const made = producers(def);
  const known = names.values.filter((v) => {
    if (v.ref.startsWith("input.")) return !isRange(def, v.ref);
    if (!isKnown(def, v.ref, user) || v.ref === "vars.exception_reason") return false;
    const p = made.get(v.ref)?.[0];
    return !p?.source || !readFields(lookups)[p.source]?.[p.field]?.hidden;
  });
  const labels = new Set(known.map((v) => v.label));
  return [...known, ...facts(def, lookups).filter((f) => !labels.has(f.label))];
}
const isRange = (def: FlowDef, ref: string) =>
  ((def.form as FormDef | undefined)?.fields ?? []).some(
    (f) => f.type === "date_range" && `input.${f.key}` === ref,
  );

/** A free variable name; people never see it. */
export function freeKey(def: FlowDef, base: string): string {
  const taken = new Set(
    Object.values(def.nodes).flatMap((n) => [
      ...Object.keys((n.assign as Obj) ?? {}),
      ...(n.type === "ask"
        ? ((n.fields as AskField[] | undefined) ?? []).map((f) => f.key)
        : Object.keys((n.fields as Obj) ?? {})),
    ]),
  );
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** The variable a read value gets; a field id is not a readable name. */
export const nameFor = (source: string, field: string) => (source === "custom" ? "alan" : field);

/** Makes sure a fact is collected before the step that needs it, and gives the value to read. */
function collect(def: FlowDef, user: string, fact: string): { def: FlowDef; ref: string } {
  const [, source, field, n] = FACT.exec(fact) as unknown as [string, string, string, string?];
  const prefix = source === "salary" ? "secret" : "vars";
  const period = source === "discipline" ? "since_months" : "since_days";
  const range = ((def.form as FormDef | undefined)?.fields ?? []).find(
    (f) => f.type === "date_range",
  )?.key;
  for (const [id, node] of Object.entries(def.nodes)) {
    if (node.type !== "read" || node.source !== source || !stillThere(def, id, user)) continue;
    if (n && (node[period] !== Number(n) || (source === "runs" && node.outcome !== "approved")))
      continue;
    const fields = (node.fields as Record<string, string>) ?? {};
    const have = Object.keys(fields).find((k) => fields[k] === field);
    if (have) return { def, ref: `${prefix}.${have}` };
    const key = freeKey(def, nameFor(source, field));
    return {
      def: {
        ...def,
        nodes: { ...def.nodes, [id]: { ...node, fields: { ...fields, [key]: field } } },
      },
      ref: `${prefix}.${key}`,
    };
  }
  const id = newNodeId(def, "read");
  const key = freeKey(def, nameFor(source, field));
  const node: FlowNode = { type: "read", source, fields: { [key]: field }, next: user };
  if (n) node[period] = Number(n);
  if (source === "runs") node.outcome = "approved";
  if (source === "leave") Object.assign(node, leaveBasics(def, node, range));
  return { def: insertBefore(def, user, id, node), ref: `${prefix}.${key}` };
}

/** Leave is counted over a date range of the form, and the counted days need a name (engine rule). */
export function leaveBasics(def: FlowDef, node: FlowNode, range: string | undefined): Obj {
  const fields = (node.fields as Record<string, string>) ?? {};
  const days = Object.keys(fields).find((k) => fields[k] === "days") ?? freeKey(def, "days");
  return {
    fields: { ...fields, [days]: "days" },
    days_var: days,
    ...(range ? { range: { var: `input.${range}` } } : {}),
  };
}

/** Swaps every fact in an expression for a value collected before the step. */
export function resolveFacts(
  def: FlowDef,
  user: string,
  x: unknown,
): { def: FlowDef; expr: unknown } {
  let d = def;
  const swap = new Map<string, string>();
  for (const ref of refsIn(x))
    if (ref.startsWith("fact:")) {
      const r = collect(d, user, ref);
      d = r.def;
      swap.set(ref, r.ref);
    }
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const ref = (v as { var?: string }).var;
    if (typeof ref === "string") return { var: swap.get(ref) ?? ref };
    return Object.fromEntries(Object.entries(v).map(([k, y]) => [k, walk(y)]));
  };
  return { def: d, expr: swap.size ? walk(x) : x };
}
