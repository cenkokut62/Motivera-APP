import { msg, t } from "@motivera/ui/i18n";
import { SGK_LEAVE_REASONS } from "@motivera/shared";
import { type BadgeTone, COUNTRIES } from "@motivera/ui";
import type { CardRoles } from "./card-roles";
import { unitPath } from "./org/data";
import type { CustomField, OrgData } from "./organization";
import type { Certificate, Language } from "./skills-section";
import type { DisciplineRecord } from "./discipline";
import type { OverviewData } from "./employee-overview";

export const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: t("Aktif"), tone: "success" },
  on_leave: { label: t("İzinde"), tone: "accent" },
  suspended: { label: t("Askıda"), tone: "warning" },
  leaving: { label: t("Ayrılış sürecinde"), tone: "warning" },
  left: { label: t("Ayrıldı"), tone: "neutral" },
};

/** How employee_managers found the line manager (migration employees_core). */
export type ManagerSource = "direct" | "position" | "unit" | "top" | "ambiguous";

export const fullName = (e: { first_name: string; last_name: string }) =>
  `${e.first_name} ${e.last_name}`;

// Columns the panel may write (grants in migration employees_core).
export const EMPLOYEE_KEYS = [
  "first_name",
  "last_name",
  "employee_no",
  "title",
  "position_id",
  "location_id",
  "manager_employee_id",
  "deputy_employee_id",
  "hire_date",
  "group_seniority_date",
  "contract_type",
  "contract_end_date",
  "probation_end_date",
  "work_mode",
  "status",
  "leave_date",
  "leave_reason",
  "work_email",
  "extension",
  "driving_licences",
  "licence_expiry_date",
  "osh_training_date",
  "education_level",
  "salary_band_id",
  "cost_center_id",
  "work_calendar_id",
] as const;
export const PERSONAL_KEYS = [
  "mobile_phone",
  "personal_email",
  "birth_date",
  "gender",
  "nationality",
  "marital_status",
  "children_count",
  "city",
  "district",
  "neighborhood",
  "address",
  "sgk_no",
  "retired",
  "military_status",
  "school",
  "school_department",
  "emergency_name",
  "emergency_relation",
  "emergency_phone",
] as const;
/** A tenant custom field (PR 2.2b-2): cw.<id> lives in employees.custom, cp.<id> in employee_personal.custom. */
export type CustomKey = `cw.${string}` | `cp.${string}`;
export type Key = (typeof EMPLOYEE_KEYS)[number] | (typeof PERSONAL_KEYS)[number] | CustomKey;
export type Form = Record<Key, string>;
export const isCustom = (k: Key): k is CustomKey => k.startsWith("cw.") || k.startsWith("cp.");
export const isPersonal = (k: Key) =>
  k.startsWith("cp.") || (PERSONAL_KEYS as readonly string[]).includes(k);
export const customKey = (f: Pick<CustomField, "id" | "personal">): CustomKey =>
  `${f.personal ? "cp" : "cw"}.${f.id}`;

export const CONTRACT = {
  indefinite: t("Belirsiz süreli"),
  fixed_term: t("Belirli süreli"),
  part_time: t("Kısmi süreli"),
  intern: t("Stajyer"),
  consultant: t("Danışman"),
};
export const WORK_MODE = {
  office: t("Ofiste"),
  hybrid: t("Hibrit"),
  remote: t("Uzaktan"),
  field: t("Sahada"),
};
export const GENDER = {
  female: t("Kadın"),
  male: t("Erkek"),
  unspecified: t("Belirtmek istemiyor"),
};
export const MARITAL = {
  single: t("Bekâr"),
  married: t("Evli"),
  divorced: t("Boşanmış"),
  widowed: t("Dul"),
};
const YES_NO = { true: t("Evet"), false: t("Hayır") };
export const MILITARY = {
  done: t("Yapıldı"),
  exempt: t("Muaf"),
  postponed: t("Tecilli"),
  not_applicable: t("Kapsam dışı"),
};
export const EDUCATION = {
  primary: t("İlkokul"),
  secondary: t("Ortaokul"),
  high_school: t("Lise"),
  associate: t("Ön lisans"),
  bachelor: t("Lisans"),
  master: t("Yüksek lisans"),
  doctorate: t("Doktora"),
};
/** Universities are listed; for these levels the firm's own earlier entries are suggested. */
const UP_TO_HIGH_SCHOOL = ["primary", "secondary", "high_school"];
export const RELATION = {
  spouse: t("Eşi"),
  parent: t("Annesi / babası"),
  child: t("Çocuğu"),
  sibling: t("Kardeşi"),
  relative: t("Akrabası"),
  friend: t("Arkadaşı"),
  other: t("Diğer"),
};
/** Turkish driving licence classes (Karayolları Trafik Yönetmeliği). */
export const LICENCE_CLASSES = [
  "M",
  "A1",
  "A2",
  "A",
  "B1",
  "B",
  "BE",
  "C1",
  "C1E",
  "C",
  "CE",
  "D1",
  "D1E",
  "D",
  "DE",
  "F",
  "G",
] as const;
/** Fields stored as arrays (comma-joined in the form) and as booleans ("true"/"false"). */
export const ARRAY_KEYS: readonly Key[] = ["driving_licences"];
export const BOOLEAN_KEYS: readonly Key[] = ["retired"];
export const NONE = "none";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Row = Record<string, string | number | boolean | string[] | null>;
interface Person {
  id: string;
  first_name: string;
  last_name: string;
  status: string;
}
export interface CardData {
  /** null on the new-employee form. */
  employee: (Row & { id: string; avatar_path: string | null }) | null;
  /** null when the viewer lacks employees.personal.view. */
  personal: Row | null;
  people: Person[];
  manager: { manager_employee_id: string | null; source: ManagerSource } | null;
  org: OrgData;
  avatarUrl?: string;
  /** Roles of the card's account; undefined without members.view or account. */
  roles?: CardRoles;
  account?: AccountInfo;
  /** Dev preview only: languages and certificates instead of a load. */
  skills?: { languages: Language[]; certificates: Certificate[] };
  /** Dev preview only: discipline records instead of a load. */
  discipline?: DisciplineRecord[];
  /** Dev preview only: the overview tab's lists instead of a load. */
  overview?: OverviewData;
  /** New form only: the tenant keeps TCKN, so the form asks for it (doc §6). */
  payrollOn?: boolean;
}

/** public.employee_account: the card's sign-in account, no secrets. */
export interface AccountInfo {
  has_account: boolean;
  password_set: boolean;
  code_expires_at: string | null;
  notified_at: string | null;
  notify_error: "no_email" | "send_failed" | null;
  /** Delivery report of the notice SMS (İleti Merkezi), null when no SMS went out. */
  sms_status: "accepted" | "delivered" | "undelivered" | null;
  /** The account signs in with another number than the card's (only HR can move it). */
  login_phone_differs: boolean;
  /** The person asked for their account to be deleted; it goes at this time unless they change their mind. */
  delete_after?: string | null;
}

export interface Ctx {
  form: Form;
  data: CardData;
  isNew: boolean;
}
/** One list: `parent` narrows it ("İstanbul", "İstanbul/Kadıköy"). "school" are the firm's own high schools. */
export interface Lookup {
  list:
    | "province"
    | "district"
    | "neighborhood"
    | "university"
    | "school"
    | "tax_office"
    | "nace"
    | "hazard";
  parent: string;
}
export interface Spec {
  key: Key;
  label: string;
  /** multi: several of `options` (stored as an array). */
  kind?: "date" | "email" | "phone" | "select" | "number" | "multi" | "country" | "lookup";
  /** lookup: the list to pick from (lib/lists), or what to choose first. Text outside the list stays allowed. */
  lookup?: (c: Ctx) => Lookup | { first: string };
  options?: (c: Ctx) => [string, string][];
  /** Label of the empty choice; a select without it always needs a value. */
  none?: (c: Ctx) => string;
  required?: boolean | ((f: Form) => boolean);
  hint?: string;
  show?: (c: Ctx) => boolean;
  max?: number;
  wide?: boolean;
  /**
   * TCKN, IBAN, salary, bank details and special-category data (health, disability, blood group).
   * Such a field is never listed unless `listable` turns it on (doc §6).
   */
  sensitive?: boolean;
  /** "Listede kullanılabilir": column, filter and sort on the personnel list. Default: !sensitive. */
  listable?: boolean;
  /** Set on a tenant custom field: its type in custom_fields. */
  custom?: CustomField["kind"];
}

const list = (o: Record<string, string>) => Object.entries(o);
export const positionOf = (c: Ctx) => c.data.org.positions.find((p) => p.id === c.form.position_id);
const others = (c: Ctx): [string, string][] =>
  c.data.people
    .filter((p) => p.id !== c.data.employee?.id && p.status !== "left")
    .map((p) => [p.id, fullName(p)]);
const leaving = (c: Ctx) => !c.isNew && ["leaving", "left"].includes(c.form.status);
const named = (l: { id: string; name: string }[]): [string, string][] =>
  l.map((x) => [x.id, x.name]);

function managerLabel(c: Ctx) {
  const m = c.data.manager;
  if (!m || c.isNew) return t("Pozisyondan belirlenir");
  if (m.source === "top") return t("Yok (en üst pozisyon)");
  if (m.source === "ambiguous") return t("Pozisyondan: belirsiz");
  const boss = c.data.people.find((p) => p.id === m.manager_employee_id);
  if (m.source === "unit" && boss)
    return t("Birim yöneticisinden: {name}", { name: fullName(boss) });
  return m.source === "position" && boss
    ? t("Pozisyondan: {name}", { name: fullName(boss) })
    : t("Pozisyondan belirlenir");
}

export const SECTIONS: { title: string; fields: Spec[] }[] = [
  {
    title: msg("Kimlik"),
    fields: [
      { key: "first_name", label: t("Ad"), required: true, max: 100 },
      { key: "last_name", label: t("Soyad"), required: true, max: 100 },
      {
        key: "employee_no",
        label: t("Sicil no"),
        required: true,
        max: 50,
        hint: t("Firmada tekil"),
      },
      { key: "title", label: t("Unvan"), max: 100, hint: t("Boşsa pozisyon adı görünür") },
    ],
  },
  {
    title: msg("Organizasyon"),
    fields: [
      {
        key: "position_id",
        label: t("Pozisyon"),
        kind: "select",
        required: true,
        wide: true,
        options: ({ form, data: { org } }) =>
          org.positions
            // The structure screen's holding position is offered only to who already has it.
            .filter((p) => p.seat !== "unassigned" || p.id === form.position_id)
            .map((p) => [p.id, `${p.name} · ${unitPath(org.departments, p.department_id)}`]),
      },
      {
        key: "location_id",
        label: t("Lokasyon"),
        kind: "select",
        options: (c) => {
          const org = c.data.org;
          const dept = org.departments.find((d) => d.id === positionOf(c)?.department_id);
          return org.locations
            .filter((l) => l.organization_id === dept?.organization_id)
            .map((l) => [l.id, l.name]);
        },
        none: (c) =>
          t("Pozisyondan: {name}", {
            name:
              c.data.org.locations.find((l) => l.id === positionOf(c)?.location_id)?.name ??
              t("belirtilmedi"),
          }),
      },
      {
        key: "manager_employee_id",
        label: t("Doğrudan yönetici"),
        kind: "select",
        options: others,
        none: managerLabel,
      },
      {
        key: "deputy_employee_id",
        label: t("Vekil"),
        kind: "select",
        options: others,
        none: () => t("Yok"),
      },
    ],
  },
  {
    title: msg("İstihdam"),
    fields: [
      { key: "hire_date", label: t("İşe giriş tarihi"), kind: "date", required: true },
      {
        key: "group_seniority_date",
        label: t("Grup kıdem tarihi"),
        kind: "date",
        hint: t("Grup şirketlerindeki ilk giriş"),
      },
      {
        key: "contract_type",
        label: t("Sözleşme tipi"),
        kind: "select",
        required: true,
        options: () => list(CONTRACT),
      },
      {
        key: "contract_end_date",
        label: t("Sözleşme bitiş tarihi"),
        kind: "date",
        required: (f) => f.contract_type === "fixed_term",
        show: (c) => c.form.contract_type === "fixed_term",
      },
      { key: "probation_end_date", label: t("Deneme süresi bitişi"), kind: "date" },
      {
        key: "salary_band_id",
        label: t("Maaş bandı"),
        kind: "select",
        options: (c) => named(c.data.org.salaryBands),
        none: () => t("Belirtilmedi"),
        show: (c) => c.data.org.salaryBands.length > 0 || Boolean(c.form.salary_band_id),
      },
      {
        key: "cost_center_id",
        label: t("Masraf merkezi"),
        kind: "select",
        options: (c) => named(c.data.org.costCenters),
        none: () => t("Belirtilmedi"),
        show: (c) => c.data.org.costCenters.length > 0 || Boolean(c.form.cost_center_id),
      },
      {
        key: "work_calendar_id",
        label: t("Çalışma takvimi"),
        kind: "select",
        options: (c) => named(c.data.org.workCalendars),
        none: () => t("Firmanın varsayılan takvimi"),
        show: (c) => c.data.org.workCalendars.length > 0 || Boolean(c.form.work_calendar_id),
      },
      {
        key: "work_mode",
        label: t("Çalışma şekli"),
        kind: "select",
        options: () => list(WORK_MODE),
        none: () => t("Belirtilmedi"),
      },
      {
        key: "status",
        label: t("Durum"),
        kind: "select",
        required: true,
        // Leaving is its own action (offboard.tsx), not a value picked here.
        options: () =>
          Object.entries(STATUS)
            .filter(([k]) => k !== "leaving" && k !== "left")
            .map(([k, s]) => [k, s.label]),
        show: (c) => !c.isNew && !leaving(c),
      },
      {
        key: "leave_date",
        label: t("Ayrılış tarihi"),
        kind: "date",
        required: (f) => f.status === "left" || f.status === "leaving",
        show: leaving,
      },
      {
        key: "leave_reason",
        label: t("SGK çıkış kodu"),
        kind: "select",
        wide: true,
        required: (f) => f.status === "left" || f.status === "leaving",
        options: () => SGK_LEAVE_REASONS.map(([k, v]) => [k, `${k} · ${v}`]),
        none: () => t("Seçilmedi"),
        show: leaving,
      },
    ],
  },
  {
    title: msg("İletişim"),
    fields: [
      { key: "mobile_phone", label: t("Cep telefonu"), kind: "phone", required: true },
      { key: "work_email", label: t("İş e-postası"), kind: "email", max: 254 },
      { key: "personal_email", label: t("Kişisel e-posta"), kind: "email", max: 254 },
      { key: "extension", label: t("Dahili"), max: 20 },
    ],
  },
  {
    title: msg("Acil durum"),
    fields: [
      { key: "emergency_name", label: t("Acil durumda aranacak kişi"), max: 200 },
      {
        key: "emergency_relation",
        label: t("Yakınlığı"),
        kind: "select",
        options: () => list(RELATION),
        none: () => t("Belirtilmedi"),
      },
      { key: "emergency_phone", label: t("Telefonu"), kind: "phone" },
    ],
  },
  {
    title: msg("Kişisel bilgiler"),
    fields: [
      { key: "birth_date", label: t("Doğum tarihi"), kind: "date" },
      {
        key: "gender",
        label: t("Cinsiyet"),
        kind: "select",
        options: () => list(GENDER),
        none: () => t("Belirtilmedi"),
      },
      {
        key: "nationality",
        label: t("Uyruk"),
        kind: "country",
        options: () => COUNTRIES,
        none: () => t("Belirtilmedi"),
      },
      {
        key: "marital_status",
        label: t("Medeni durum"),
        kind: "select",
        options: () => list(MARITAL),
        none: () => t("Belirtilmedi"),
      },
      { key: "children_count", label: t("Çocuk sayısı"), kind: "number" },
    ],
  },
  {
    title: msg("Adres"),
    fields: [
      {
        key: "city",
        label: t("İl"),
        kind: "lookup",
        max: 100,
        lookup: () => ({ list: "province", parent: "" }),
      },
      {
        key: "district",
        label: t("İlçe"),
        kind: "lookup",
        max: 100,
        lookup: ({ form }) =>
          form.city ? { list: "district", parent: form.city } : { first: t("Önce il seçin") },
      },
      {
        key: "neighborhood",
        label: t("Mahalle veya köy"),
        kind: "lookup",
        max: 100,
        lookup: ({ form }) =>
          form.city && form.district
            ? { list: "neighborhood", parent: `${form.city}/${form.district}` }
            : { first: t("Önce ilçe seçin") },
      },
      { key: "address", label: t("Cadde, sokak ve kapı no"), max: 500, wide: true },
    ],
  },
  {
    title: msg("Yasal"),
    fields: [
      { key: "sgk_no", label: t("SGK sicil no"), max: 26, hint: t("Yalnızca rakam") },
      {
        key: "retired",
        label: t("Emekli"),
        kind: "select",
        options: () => list(YES_NO),
        none: () => t("Belirtilmedi"),
      },
      {
        key: "military_status",
        label: t("Askerlik durumu"),
        kind: "select",
        options: () => list(MILITARY),
        none: () => t("Belirtilmedi"),
        show: (c) => c.form.gender !== "female",
      },
      {
        key: "licence_expiry_date",
        label: t("Ehliyet geçerlilik bitişi"),
        kind: "date",
        show: (c) => Boolean(c.form.driving_licences),
      },
      {
        key: "driving_licences",
        label: t("Ehliyet sınıfları"),
        kind: "multi",
        wide: true,
        options: () => LICENCE_CLASSES.map((k) => [k, k]),
      },
    ],
  },
  {
    title: msg("Eğitim ve İSG"),
    fields: [
      {
        key: "education_level",
        label: t("Öğrenim durumu"),
        kind: "select",
        options: () => list(EDUCATION),
        none: () => t("Belirtilmedi"),
      },
      {
        key: "school",
        label: t("Okul"),
        kind: "lookup",
        max: 200,
        lookup: ({ form }) => ({
          list: UP_TO_HIGH_SCHOOL.includes(form.education_level) ? "school" : "university",
          parent: "",
        }),
      },
      { key: "school_department", label: t("Bölüm"), max: 200 },
      { key: "osh_training_date", label: t("Son İSG eğitimi"), kind: "date" },
    ],
  },
];

/** Where a custom field shows on the card: its department, or any department of its organization. */
export function customShown(x: CustomField, c: Ctx) {
  if (!x.department_id && !x.organization_id) return true;
  const department = c.data.org.departments.find((d) => d.id === positionOf(c)?.department_id);
  return x.department_id
    ? department?.id === x.department_id
    : department?.organization_id === x.organization_id;
}

/** Choices typed one per line (or comma separated): trimmed, unique, non-empty. */
export function parseOptions(raw: string) {
  return [
    ...new Set(
      raw
        .split(/[\n,]/)
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  ];
}

export const CUSTOM_SECTION = msg("Ek alanlar");
const NOT_SET = () => t("Seçilmedi");

/** The tenant's custom fields as one card section; empty when there are none. */
export function customSections(fields: CustomField[]): { title: string; fields: Spec[] }[] {
  if (!fields.length) return [];
  const spec = (x: CustomField): Spec => {
    const base = {
      key: customKey(x),
      label: x.label,
      custom: x.kind,
      listable: x.listable,
      show: (c: Ctx) => customShown(x, c),
    };
    const choices = (): [string, string][] => (x.options ?? []).map((o) => [o, o]);
    switch (x.kind) {
      case "select":
        return { ...base, kind: "select", options: choices, none: NOT_SET };
      case "multi":
        return { ...base, kind: "multi", options: choices, wide: true };
      case "boolean":
        return { ...base, kind: "select", options: () => list(YES_NO), none: NOT_SET };
      case "person":
        return { ...base, kind: "select", options: others, none: NOT_SET };
      case "number":
      case "date":
        return { ...base, kind: x.kind };
      default:
        return { ...base, max: 500 };
    }
  };
  return [{ title: CUSTOM_SECTION, fields: fields.map(spec) }];
}

/** Built-in sections plus the tenant's custom ones. */
export const allSections = (org: OrgData) => [...SECTIONS, ...customSections(org.customFields)];

/** The value of a custom key in a row's custom object (keyed by field id). */
export function customValue(row: Row | null | undefined, k: CustomKey) {
  const custom = row?.custom as unknown as Record<string, unknown> | null | undefined;
  return (custom?.[k.slice(3)] ?? null) as string | number | boolean | string[] | null;
}

export function toForm(d: CardData): Form {
  const f = {} as Form;
  const text = (v: unknown) => (v == null ? "" : Array.isArray(v) ? v.join(",") : String(v));
  for (const k of [...EMPLOYEE_KEYS, ...PERSONAL_KEYS]) {
    f[k] = text(isPersonal(k) ? d.personal?.[k] : d.employee?.[k]);
  }
  for (const x of d.org.customFields) {
    const k = customKey(x);
    f[k] = text(customValue(x.personal ? d.personal : d.employee, k));
  }
  if (!d.employee) {
    f.contract_type = "indefinite";
    f.status = "active";
  }
  return f;
}

/** "P2M" as [2, "M"]. */
export function parsePeriod(period: string | null | undefined): [number, "M" | "D"] | null {
  const m = /^P(\d+)([MD])$/.exec(period ?? "");
  return m ? [Number(m[1]), m[2] as "M" | "D"] : null;
}
export function periodLabel(period: string | null | undefined) {
  const p = parsePeriod(period);
  return p && (p[1] === "M" ? t("{count} ay", { count: p[0] }) : t("{count} gün", { count: p[0] }));
}

/** Hire date plus the firm's probation period; a month end stays a month end (31 December + 2 months: 28 February). */
export function probationEnd(hireDate: string, period: string | null | undefined): string {
  const p = parsePeriod(period);
  const [y, m, d] = hireDate.split("-").map(Number);
  // A year being typed ("0002") is not a date yet.
  if (!p || !y || y < 1900 || !m || !d) return "";
  const end =
    p[1] === "D"
      ? new Date(Date.UTC(y, m - 1, d + p[0]))
      : new Date(
          Date.UTC(y, m - 1 + p[0], Math.min(d, new Date(Date.UTC(y, m + p[0], 0)).getUTCDate())),
        );
  return end.toISOString().slice(0, 10);
}

/** One field changed: what depended on the old value follows or empties. */
export function changeField(f: Form, k: Key, v: string, { data, isNew }: Omit<Ctx, "form">): Form {
  const next = { ...f, [k]: v };
  // A new position may be in another organization: its own location no longer fits.
  if (k === "position_id") next.location_id = "";
  if (k === "gender" && v === "female") next.military_status = "";
  if (k === "city" && v !== f.city) next.district = next.neighborhood = "";
  if (k === "district" && v !== f.district) next.neighborhood = "";
  if (k === "hire_date") {
    const period = data.org.probationPeriod;
    const saved = data.employee;
    // An old card without a probation end is not given one by a corrected hire date. Judged by the saved card:
    // while a year is typed ("0002") the form's own end date is empty for a moment.
    const follows =
      isNew ||
      (saved?.probation_end_date &&
        saved.probation_end_date === probationEnd(saved.hire_date as string, period));
    // A date set by hand stays.
    if (
      follows &&
      (!f.probation_end_date || f.probation_end_date === probationEnd(f.hire_date, period))
    )
      next.probation_end_date = probationEnd(v, period);
  }
  return next;
}

/**
 * The form after the card was read again (someone else saved, a setting changed): fields the viewer has
 * changed and not saved keep their value.
 */
export function mergeForm(now: Form, before: Form, fresh: Form): Form {
  const kept = Object.entries(now).filter(([k, v]) => k in fresh && v !== before[k as Key]);
  return { ...fresh, ...Object.fromEntries(kept) };
}

/** The database value of a form field: null when empty, else typed by the field. */
export function fieldValue(k: Key, raw: string | undefined, spec?: Spec) {
  const v = (raw ?? "").trim();
  if (v === "") return null;
  if (spec?.custom === "number") return Number(v.replace(",", "."));
  if (spec?.custom === "multi") return v.split(",");
  if (spec?.custom === "boolean") return v === "true";
  if (spec?.custom) return v;
  if (k === "children_count") return Number(v);
  if (ARRAY_KEYS.includes(k)) return v.split(",");
  if (BOOLEAN_KEYS.includes(k)) return v === "true";
  return v;
}

/**
 * What a card save sends: the kept fields of each table, plus that table's whole custom object
 * (keyed by field id) when one of its custom fields is kept. Used by the card and the Excel import.
 */
export function cardPayload(form: Form, org: OrgData, keep: (k: Key) => boolean) {
  const specs = allSections(org).flatMap((s) => s.fields);
  const pick = (keys: readonly Key[]) =>
    Object.fromEntries(keys.filter(keep).map((k) => [k, fieldValue(k, form[k])]));
  const custom = (personal: boolean) => {
    const own = org.customFields.filter((x) => x.personal === personal);
    if (!own.some((x) => keep(customKey(x)))) return {};
    return {
      custom: Object.fromEntries(
        own.map((x) => {
          const k = customKey(x);
          return [
            x.id,
            fieldValue(
              k,
              form[k],
              specs.find((s) => s.key === k),
            ),
          ];
        }),
      ),
    };
  };
  return {
    employee: { ...pick(EMPLOYEE_KEYS), ...custom(false) },
    personal: { ...pick(PERSONAL_KEYS), ...custom(true) },
  };
}

/** Field errors before anything is sent; the database checks the same rules again. */
export const isRequired = (x: Spec, f: Form) =>
  typeof x.required === "function" ? x.required(f) : Boolean(x.required);

export function validate(f: Form, visible: (k: Key) => boolean, custom: Spec[] = []) {
  const e: Partial<Record<Key, string>> = {};
  const need = (k: Key, msg = t("Zorunlu alan")) => {
    if (visible(k) && !f[k]?.trim()) e[k] = msg;
  };
  for (const s of SECTIONS) for (const x of s.fields) if (isRequired(x, f)) need(x.key);
  if (visible("mobile_phone") && !f.mobile_phone)
    e.mobile_phone = t("Geçerli bir cep telefonu yazın");
  for (const k of ["work_email", "personal_email"] as const)
    if (f[k] && !EMAIL.test(f[k])) e[k] = t("Geçerli bir e-posta adresi yazın");
  for (const k of ["contract_end_date", "probation_end_date", "leave_date"] as const)
    if (f[k] && f.hire_date && f[k] < f.hire_date) e[k] = t("İşe giriş tarihinden önce olamaz");
  if (f.nationality && !/^[A-Z]{2}$/.test(f.nationality)) e.nationality = t("İki harfli ülke kodu");
  if (f.children_count && !(Number(f.children_count) >= 0 && Number(f.children_count) <= 30))
    e.children_count = t("0 ile 30 arasında");
  if (f.sgk_no && !/^[0-9]{1,26}$/.test(f.sgk_no)) e.sgk_no = t("Yalnızca rakam");
  for (const x of custom) {
    const v = f[x.key];
    if (x.custom === "number" && v && !Number.isFinite(Number(v.replace(",", "."))))
      e[x.key] = t("Yalnızca sayı");
  }
  return e;
}

/** Card tabs (and the steps of the new-card form): each SECTIONS title belongs to exactly one tab. */
export const CARD_TABS: { id: string; label: string; sections: string[] }[] = [
  { id: "kimlik", label: t("Kimlik"), sections: [msg("Kimlik")] },
  { id: "organizasyon", label: t("Organizasyon"), sections: [msg("Organizasyon")] },
  { id: "istihdam", label: t("İstihdam"), sections: [msg("İstihdam")] },
  { id: "iletisim", label: t("İletişim"), sections: [msg("İletişim"), msg("Acil durum")] },
  { id: "kisisel", label: t("Kişisel"), sections: [msg("Kişisel bilgiler"), msg("Adres")] },
  { id: "yasal", label: t("Yasal"), sections: [msg("Yasal")] },
  { id: "egitim", label: t("Eğitim"), sections: [msg("Eğitim ve İSG")] },
  { id: "ek", label: t("Ek alanlar"), sections: [CUSTOM_SECTION] },
];

/** Steps of the new-card form: what is required comes in the first two, a review follows the last. */
export const NEW_STEPS: typeof CARD_TABS = [
  { id: "kimlik", label: t("Kimlik ve iletişim"), sections: [msg("Kimlik"), msg("İletişim")] },
  { id: "is", label: t("Pozisyon ve iş"), sections: [msg("Organizasyon"), msg("İstihdam")] },
  {
    id: "kisisel",
    label: t("Kişisel"),
    sections: [msg("Kişisel bilgiler"), msg("Adres"), msg("Acil durum")],
  },
  {
    id: "egitim",
    label: t("Eğitim ve yasal"),
    sections: [msg("Eğitim ve İSG"), msg("Yasal"), CUSTOM_SECTION],
  },
];

export interface CardGroup {
  id: string;
  label: string;
  sections: { title: string; fields: Spec[] }[];
  fields: Spec[];
}

/** Tabs with their visible fields; a tab with nothing visible is left out. */
export function cardGroups(
  visible: (k: Key) => boolean,
  sections = SECTIONS,
  tabs = CARD_TABS,
): CardGroup[] {
  return tabs
    .map((t) => {
      const own = t.sections
        .flatMap((title) => sections.filter((s) => s.title === title))
        .map((s) => ({ ...s, fields: s.fields.filter((x) => visible(x.key)) }))
        .filter((s) => s.fields.length);
      return { id: t.id, label: t.label, sections: own, fields: own.flatMap((s) => s.fields) };
    })
    .filter((g) => g.sections.length);
}

/** Index of the first tab holding an error, or -1. */
export const groupWithError = (groups: CardGroup[], errors: Partial<Record<Key, string>>) =>
  groups.findIndex((g) => g.fields.some((x) => errors[x.key]));
