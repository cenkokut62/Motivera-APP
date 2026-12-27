import { dateLocale, t } from "@motivera/ui/i18n";
import {
  COMPANY_TYPES,
  HAZARD_CLASSES,
  LEGAL_TEXT_LABELS,
  PAY_TYPES,
  SECTORS,
  SGK_LEAVE_REASONS,
  TENANT_PROFILE_FIELDS,
  TENANT_PROFILE_LABELS,
  type TenantProfileField,
} from "@motivera/shared";
import { type Zippable, strToU8 } from "fflate";
import { KIND_LABEL, STATUS_LABEL } from "./announcements";
import { AUDIENCES } from "./audience";
import { KIND_LABEL as CHECKLIST_KIND, WHO_LABEL } from "./checklists-parts";
import { toCsv } from "@motivera/ui/csv";
import { ABSENCE_KINDS } from "./absence-kinds";
import { DISCIPLINE_KINDS } from "./discipline";
import {
  CONTRACT,
  EDUCATION,
  GENDER,
  MARITAL,
  MILITARY,
  RELATION,
  STATUS,
  WORK_MODE,
} from "./employee-form";
import { LANGUAGES, LEVELS } from "./skills-section";

type Row = Record<string, unknown>;
export interface ExportFile {
  bucket: string;
  path: string;
  folder: string;
  name: string;
}
/** Answer of rpc export_tenant_data: one array (or null) per table, plus the list of stored files. */
export type ExportData = Record<string, Row[] | null> & { files: ExportFile[] };

type Map = Record<string, string>;
type Column = [key: string, label: string, map?: Map | ((v: string) => string)];
/** Excel drops leading zeros and rounds long digit strings; the quote keeps them as text. */
const asText = (v: string) => `'${v}`;
const decimal = (v: string) => v.replace(".", ",");
const shown = (o: Map): Map => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v)]));
const NO: Column = ["employee_no", t("Sicil")];
const NAME: Column = ["name", t("Ad soyad")];
const PROFILE_FORMAT: Partial<Record<TenantProfileField, Column[2]>> = {
  sector: shown(SECTORS),
  company_type: shown(COMPANY_TYPES),
  hazard_class: shown(HAZARD_CLASSES),
  tax_no: asText,
  mersis_no: asText,
  postal_code: asText,
  sgk_workplace_no: asText,
  nace_code: asText,
};

export const SHEETS: [key: string, file: string, columns: Column[]][] = [
  [
    "tenant_profile",
    "firma-profili",
    TENANT_PROFILE_FIELDS.map((f): Column => [f, t(TENANT_PROFILE_LABELS[f]), PROFILE_FORMAT[f]]),
  ],
  [
    "employees",
    "personel",
    [
      NO,
      ["first_name", t("Ad")],
      ["last_name", t("Soyad")],
      [
        "status",
        t("Durum"),
        Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label])),
      ],
      ["organization", t("Organizasyon")],
      ["department", t("Bölüm", undefined, "department")],
      ["team", t("Ekip")],
      ["position", t("Pozisyon")],
      ["location", t("Lokasyon")],
      ["title", t("Unvan")],
      ["manager", t("Yönetici")],
      ["deputy", t("Vekil")],
      ["hire_date", t("İşe giriş")],
      ["group_seniority_date", t("Grup kıdem tarihi")],
      ["contract_type", t("Sözleşme"), CONTRACT],
      ["contract_end_date", t("Sözleşme bitişi")],
      ["probation_end_date", t("Deneme süresi bitişi")],
      ["work_mode", t("Çalışma şekli"), WORK_MODE],
      ["leave_date", t("Ayrılış tarihi")],
      ["leave_reason", t("Ayrılış nedeni"), Object.fromEntries(SGK_LEAVE_REASONS)],
      ["work_email", t("İş e-postası")],
      ["extension", t("Dahili")],
      ["driving_licences", t("Ehliyet")],
      ["licence_expiry_date", t("Ehliyet geçerliliği")],
      ["osh_training_date", t("İSG eğitimi")],
      ["education_level", t("Öğrenim"), EDUCATION],
      ["school", t("Okul")],
      ["school_department", t("Okul bölümü")],
      ["salary_band", t("Ücret bandı")],
      ["cost_center", t("Masraf merkezi")],
      ["mobile_phone", t("Cep telefonu")],
      ["personal_email", t("Kişisel e-posta")],
      ["birth_date", t("Doğum tarihi")],
      ["gender", t("Cinsiyet"), GENDER],
      ["nationality", t("Uyruk")],
      ["marital_status", t("Medeni durum"), MARITAL],
      ["children_count", t("Çocuk sayısı")],
      ["address", t("Adres")],
      ["district", t("İlçe")],
      ["neighborhood", t("Mahalle")],
      ["city", t("İl")],
      ["sgk_no", "SGK sicil no", asText],
      ["retired", t("Emekli")],
      ["military_status", t("Askerlik"), MILITARY],
      ["emergency_name", t("Acil durum kişisi")],
      ["emergency_relation", t("Yakınlığı"), RELATION],
      ["emergency_phone", t("Acil durum telefonu")],
    ],
  ],
  [
    "custom_values",
    "personel-ozel-alanlar",
    [NO, NAME, ["field", t("Alan")], ["value", t("Değer")]],
  ],
  [
    "history",
    "personel-gorev-gecmisi",
    [
      NO,
      NAME,
      ["valid_from", t("Başlangıç")],
      ["organization", t("Organizasyon")],
      ["department", t("Departman")],
      ["team", t("Ekip")],
      ["position", t("Pozisyon")],
    ],
  ],
  [
    "secure",
    "personel-kimlik-ve-banka",
    [NO, NAME, ["national_id", "TCKN", asText], ["iban", "IBAN"]],
  ],
  [
    "salaries",
    "personel-ucret",
    [
      NO,
      NAME,
      ["valid_from", t("Geçerlilik başlangıcı")],
      ["pay_type", t("Ücret tipi"), shown(PAY_TYPES)],
      ["currency", t("Para birimi")],
      ["net", t("Net"), decimal],
      ["gross", t("Brüt"), decimal],
    ],
  ],
  [
    "special",
    "personel-saglik",
    [
      NO,
      NAME,
      ["disability", t("Engellilik"), { none: t("Yok"), present: t("Var") }],
      ["disability_rate", t("Oran (%)")],
      ["blood_group", t("Kan grubu")],
      ["health_check_date", t("Sağlık muayenesi")],
    ],
  ],
  [
    "languages",
    "personel-diller",
    [NO, NAME, ["language", t("Dil"), LANGUAGES], ["level", t("Seviye"), LEVELS]],
  ],
  [
    "certificates",
    "personel-sertifikalar",
    [
      NO,
      NAME,
      ["certificate", t("Sertifika")],
      ["issuer", t("Veren kurum")],
      ["expires_on", t("Geçerlilik")],
    ],
  ],
  [
    "employee_documents",
    "personel-belgeleri",
    [
      NO,
      NAME,
      ["kind", t("Tür")],
      ["title", t("Başlık")],
      ["valid_until", t("Geçerlilik")],
      ["created_at", t("Yüklenme")],
    ],
  ],
  [
    "consents",
    "personel-onam-kayitlari",
    [
      NO,
      NAME,
      [
        "kind",
        t("Metin"),
        { special_data: t("Özel nitelikli veri rızası"), privacy_notice: t("Aydınlatma metni") },
      ],
      ["version", t("Sürüm")],
      [
        "source",
        t("Kanal"),
        { mobile: t("Mobil uygulama"), paper: t("Kâğıt"), online: t("Uygulama ya da panel") },
      ],
      ["given_at", t("Verildi")],
      ["withdrawn_at", t("Geri çekildi")],
    ],
  ],
  [
    "discipline",
    "disiplin",
    [
      NO,
      NAME,
      ["kind", t("Tür"), DISCIPLINE_KINDS],
      ["issued_on", t("Tarih")],
      ["ends_on", t("Bitiş")],
      ["note", t("Açıklama")],
    ],
  ],
  [
    "departments",
    "bolumler",
    [
      ["organization", t("Organizasyon")],
      ["department", t("Bölüm", undefined, "department")],
      ["parent", t("Bağlı olduğu bölüm")],
      ["manager", t("Yönetici")],
    ],
  ],
  [
    "department_budgets",
    "bolum-butceleri",
    [
      ["department", t("Bölüm", undefined, "department")],
      ["amount", t("Aylık bütçe (TL)")],
    ],
  ],
  [
    "absences",
    "devamsizlik",
    [
      ["employee_no", t("Sicil")],
      ["kind", t("Tür"), ABSENCE_KINDS],
      ["from", t("Başlangıç")],
      ["to", t("Bitiş")],
      ["time", t("Saat")],
      ["minutes", t("Dakika")],
      ["days", t("İş günü")],
    ],
  ],
  [
    "training_records",
    "egitimler",
    [
      ["employee_no", t("Sicil")],
      ["training", t("Eğitim", undefined, "training")],
      ["completed_on", t("Tamamlandı")],
      ["expires_on", t("Geçerlilik sonu")],
    ],
  ],
  [
    "surveys",
    "anketler",
    [
      ["title", t("Anket")],
      ["opened_on", t("Açıldı")],
      ["closed_on", t("Kapandı")],
      ["results", t("Toplu sonuç")],
      ["actions", t("Alınan aksiyonlar")],
    ],
  ],
  [
    "performance",
    "performans",
    [
      ["period", t("Dönem")],
      ["employee_no", t("Sicil")],
      ["score", t("Puan")],
      ["reason", t("Kalibrasyon gerekçesi")],
      ["goals", t("Hedefler")],
      ["reviews", t("Değerlendirmeler")],
    ],
  ],
  [
    "positions",
    "pozisyonlar",
    [
      ["organization", t("Organizasyon")],
      ["department", t("Bölüm", undefined, "department")],
      ["team", t("Ekip")],
      ["position", t("Pozisyon")],
      ["reports_to", t("Bağlı olduğu pozisyon")],
      ["location", t("Lokasyon")],
      ["headcount", t("Kadro")],
    ],
  ],
  [
    "locations",
    "lokasyonlar",
    [
      ["organization", t("Organizasyon")],
      ["location", t("Lokasyon")],
    ],
  ],
  [
    "leave_balances",
    "izin-bakiyeleri",
    [
      NO,
      NAME,
      ["accrued", t("Hak edilen")],
      ["adjusted", t("Düzeltme")],
      ["used", t("Kullanılan")],
      ["balance", t("Kalan")],
    ],
  ],
  [
    "advances",
    "avanslar",
    [
      NO,
      NAME,
      ["advance", t("Avans kimliği")],
      ["kind", t("Tür"), { salary: t("Maaş"), travel: t("İş / seyahat") }],
      ["return_on", t("Dönüş tarihi")],
      ["converted_on", t("Maaş avansına dönüşüm")],
      ["doc_due_on", t("Belge son günü")],
      ["doc_seen_at", t("Belge görüldü")],
      ["amount", t("Tutar")],
      ["installments", t("Taksit sayısı")],
      [
        "status",
        t("Durum"),
        {
          approved: t("Ödeme bekliyor"),
          paid: t("Kesiliyor"),
          closed: t("Kapandı"),
          cancelled: t("İptal"),
        },
      ],
      ["paid_on", t("Ödeme tarihi")],
      ["note", t("Not")],
      ["created_at", t("Kayıt")],
    ],
  ],
  [
    "advance_installments",
    "avans-taksitleri",
    [
      NO,
      ["advance", t("Avans kimliği")],
      ["month", t("Kesinti ayı")],
      ["amount", t("Tutar")],
      ["deducted_on", t("Kesildiği tarih")],
    ],
  ],
  [
    "advance_settlements",
    "avans-kapatmalari",
    [
      NO,
      ["advance", t("Avans kimliği")],
      ["amount", t("Sayılan tutar")],
      ["claimed", t("Belge tutarı")],
      ["note", t("Not")],
      ["created_at", t("Kayıt")],
    ],
  ],
  [
    "leave_entries",
    "izin-hareketleri",
    [
      NO,
      NAME,
      [
        "kind",
        t("Tür"),
        { opening: t("Başlangıç bakiyesi"), adjust: t("Düzeltme"), used: t("Kullanım") },
      ],
      ["days", t("Gün", undefined, "days")],
      ["on_date", t("Tarih")],
      ["note", t("Not")],
    ],
  ],
  [
    "requests",
    "talepler",
    [
      ["request", t("Talep no")],
      ["flow", t("Akış")],
      NO,
      NAME,
      [
        "status",
        t("Durum"),
        {
          running: t("İşleniyor"),
          waiting: t("Bekliyor"),
          completed: t("Tamamlandı"),
          failed: t("Hata"),
          cancelled: t("Geri çekildi"),
        },
      ],
      [
        "outcome",
        t("Sonuç"),
        { approved: t("Onaylandı"), rejected: t("Reddedildi"), completed: t("Tamamlandı") },
      ],
      ["started_at", t("Başlangıç")],
      ["ended_at", t("Bitiş")],
    ],
  ],
  [
    "request_fields",
    "talep-form-bilgileri",
    [
      ["request", t("Talep no")],
      ["field", t("Alan")],
      ["value", t("Değer")],
    ],
  ],
  [
    "approvals",
    "onaylar",
    [
      ["request", t("Talep no")],
      ["employee_no", t("Onaylayan sicil")],
      ["name", t("Onaylayan")],
      [
        "status",
        t("Karar"),
        {
          pending: t("Bekliyor"),
          approved: t("Onaylandı"),
          rejected: t("Reddedildi"),
          cancelled: t("İptal edildi"),
          escalated: t("Üst onaya geçti"),
        },
      ],
      ["comment", t("Açıklama")],
      ["created_at", t("Gönderildi")],
      ["decided_at", t("Karar tarihi")],
    ],
  ],
  [
    "tasks",
    "akis-gorevleri",
    [
      ["request", t("Talep no")],
      ["employee_no", t("Sicil")],
      ["name", t("Atanan")],
      ["kind", t("Tür"), { task: t("Görev"), ask: t("Bilgi isteği") }],
      ["title", t("Başlık")],
      ["note", t("Açıklama")],
      ["answer", t("Yanıt")],
      [
        "status",
        t("Durum"),
        {
          pending: t("Bekliyor"),
          done: t("Tamamlandı"),
          escalated: t("Üst yöneticiye geçti"),
          cancelled: t("İptal edildi"),
        },
      ],
      ["created_at", t("Verildi")],
      ["done_at", t("Tamamlandı")],
    ],
  ],
  [
    "announcements",
    "duyurular",
    [
      ["title", t("Başlık")],
      ["kind", t("Tür"), KIND_LABEL],
      ["status", t("Durum"), STATUS_LABEL],
      [
        "audience",
        t("Kime"),
        Object.fromEntries(Object.entries(AUDIENCES).map(([k, v]) => [k, v.label])),
      ],
      ["published_at", t("Yayın")],
      ["body", t("Metin")],
    ],
  ],
  [
    "announcement_reads",
    "duyuru-okunma",
    [
      ["title", t("Duyuru")],
      ["published_at", t("Yayın")],
      NO,
      NAME,
      ["read_at", t("Okudu")],
      ["acked_at", t("Onayladı")],
    ],
  ],
  [
    "company_documents",
    "evrak",
    [
      ["title", t("Evrak")],
      ["category", t("Kategori")],
      ["description", t("Açıklama")],
      ["status", t("Durum"), { active: t("Yürürlükte"), archived: t("Arşivde") }],
      ["valid_until", t("Geçerlilik")],
      ["version", t("Sürüm")],
      ["note", t("Sürüm notu")],
      ["created_at", t("Yüklenme")],
    ],
  ],
  [
    "document_acks",
    "evrak-onaylari",
    [["title", t("Evrak")], ["version", t("Sürüm")], NO, NAME, ["acked_at", t("Onay tarihi")]],
  ],
  [
    "assets",
    "zimmet-kalemleri",
    [
      ["tag", t("Zimmet no")],
      ["asset", t("Kalem")],
      ["category", t("Kategori")],
      ["serial_no", t("Seri no"), asText],
      [
        "status",
        t("Durum"),
        { in_stock: t("Depoda"), assigned: t("Zimmetli"), retired: t("Kullanım dışı") },
      ],
      ["note", t("Not")],
    ],
  ],
  [
    "asset_assignments",
    "zimmet-hareketleri",
    [
      ["tag", t("Zimmet no")],
      ["asset", t("Kalem")],
      NO,
      NAME,
      ["assigned_at", t("Veriliş")],
      ["confirmed_at", t("Teslim onayı")],
      ["returned_at", t("İade")],
      ["note", t("Not")],
      ["return_note", t("İade notu")],
    ],
  ],
  [
    "checklist_tasks",
    "surecler",
    [
      ["kind", t("Süreç"), CHECKLIST_KIND],
      NO,
      NAME,
      ["anchor_on", t("Süreç tarihi")],
      ["task", t("Görev")],
      ["who", t("Sorumlu"), WHO_LABEL],
      ["assignee", t("Atanan")],
      ["due_on", t("Son gün")],
      ["done_at", t("Tamamlandı")],
    ],
  ],
  [
    "policies",
    "yonetmelikler",
    [
      ["policy", t("Yönetmelik")],
      ["version", t("Sürüm")],
      [
        "status",
        t("Durum"),
        { draft: t("Taslak"), published: t("Yayında"), archived: t("Arşivde") },
      ],
      ["published_at", t("Yayın")],
      ["body", t("Metin")],
    ],
  ],
  [
    "policy_acks",
    "yonetmelik-onaylari",
    [
      ["policy", t("Yönetmelik")],
      ["version", t("Sürüm")],
      NO,
      NAME,
      ["acked_at", t("Onay tarihi")],
    ],
  ],
  [
    "policy_parameters",
    "yonetmelik-parametreleri",
    [
      ["policy", t("Yönetmelik")],
      ["version", t("Sürüm")],
      ["code", t("Kod")],
      ["label", t("Parametre")],
      ["value", t("Değer")],
      ["unit", t("Birim")],
    ],
  ],
  [
    "legal_texts",
    "yasal-metinler",
    [
      ["kind", t("Metin"), shown(LEGAL_TEXT_LABELS)],
      ["version", t("Sürüm")],
      ["published_at", t("Yayın")],
      ["body", t("Metin")],
    ],
  ],
];

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { timeZone: "UTC" });
const timeFmt = new Intl.DateTimeFormat(dateLocale(), {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

export function exportCell(v: unknown, map?: Column[2]): unknown {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") return String(v).replace(".", ",");
  const s = String(v);
  if (map) return typeof map === "function" ? map(s) : (map[s] ?? s);
  // Date range field of a request form.
  const range = /^\{"to": "([\d-]+)", "from": "([\d-]+)"\}$/.exec(s);
  if (range) return `${exportCell(range[2])} - ${exportCell(range[1])}`;
  if (s === "true" || s === "false") return s === "true" ? t("Evet") : t("Hayır");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dateFmt.format(new Date(s));
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return timeFmt.format(new Date(s));
  return s;
}

/** CSV files of the export; a table without rows gets no file. */
export function exportTables(data: ExportData): Zippable {
  const out: Zippable = {};
  for (const [key, file, all] of SHEETS) {
    const rows = data[key];
    if (!rows?.length) continue;
    // A column the server left out (sensitive data not asked for) is left out here too.
    const columns = all.filter(([k]) => rows.some((r) => k in r));
    out[`tablolar/${file}.csv`] = strToU8(
      toCsv(
        columns.map((c) => c[1]),
        rows.map((r) => columns.map((c) => exportCell(r[c[0]], c[2]))),
      ),
    );
  }
  return out;
}

/** Path of each file inside the ZIP, in order: safe characters, real extension, no two alike. */
export function zipPaths(files: ExportFile[]): string[] {
  const seen = new Set<string>();
  return files.map((f) => {
    const ext = /\.[a-z0-9]+$/i.exec(f.path)?.[0] ?? "";
    // eslint-disable-next-line no-control-regex
    const base = f.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim();
    let path = `${f.folder}/${base}${ext}`;
    // Windows and macOS treat "Kimlik" and "kimlik" as one file.
    for (let n = 2; seen.has(path.toLowerCase()); n++) path = `${f.folder}/${base} (${n})${ext}`;
    seen.add(path.toLowerCase());
    return path;
  });
}
