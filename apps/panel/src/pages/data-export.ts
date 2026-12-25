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
import { ABSENCE_KINDS } from "./absence-block";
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
const NO: Column = ["employee_no", "Sicil"];
const NAME: Column = ["name", "Ad soyad"];
const PROFILE_FORMAT: Partial<Record<TenantProfileField, Column[2]>> = {
  sector: SECTORS,
  company_type: COMPANY_TYPES,
  hazard_class: HAZARD_CLASSES,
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
    TENANT_PROFILE_FIELDS.map((f): Column => [f, TENANT_PROFILE_LABELS[f], PROFILE_FORMAT[f]]),
  ],
  [
    "employees",
    "personel",
    [
      NO,
      ["first_name", "Ad"],
      ["last_name", "Soyad"],
      ["status", "Durum", Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]))],
      ["organization", "Organizasyon"],
      ["department", "Bölüm"],
      ["team", "Ekip"],
      ["position", "Pozisyon"],
      ["location", "Lokasyon"],
      ["title", "Unvan"],
      ["manager", "Yönetici"],
      ["deputy", "Vekil"],
      ["hire_date", "İşe giriş"],
      ["group_seniority_date", "Grup kıdem tarihi"],
      ["contract_type", "Sözleşme", CONTRACT],
      ["contract_end_date", "Sözleşme bitişi"],
      ["probation_end_date", "Deneme süresi bitişi"],
      ["work_mode", "Çalışma şekli", WORK_MODE],
      ["leave_date", "Ayrılış tarihi"],
      ["leave_reason", "Ayrılış nedeni", Object.fromEntries(SGK_LEAVE_REASONS)],
      ["work_email", "İş e-postası"],
      ["extension", "Dahili"],
      ["driving_licences", "Ehliyet"],
      ["licence_expiry_date", "Ehliyet geçerliliği"],
      ["osh_training_date", "İSG eğitimi"],
      ["education_level", "Öğrenim", EDUCATION],
      ["school", "Okul"],
      ["school_department", "Okul bölümü"],
      ["salary_band", "Ücret bandı"],
      ["cost_center", "Masraf merkezi"],
      ["mobile_phone", "Cep telefonu"],
      ["personal_email", "Kişisel e-posta"],
      ["birth_date", "Doğum tarihi"],
      ["gender", "Cinsiyet", GENDER],
      ["nationality", "Uyruk"],
      ["marital_status", "Medeni durum", MARITAL],
      ["children_count", "Çocuk sayısı"],
      ["address", "Adres"],
      ["district", "İlçe"],
      ["neighborhood", "Mahalle"],
      ["city", "İl"],
      ["sgk_no", "SGK sicil no", asText],
      ["retired", "Emekli"],
      ["military_status", "Askerlik", MILITARY],
      ["emergency_name", "Acil durum kişisi"],
      ["emergency_relation", "Yakınlığı", RELATION],
      ["emergency_phone", "Acil durum telefonu"],
    ],
  ],
  ["custom_values", "personel-ozel-alanlar", [NO, NAME, ["field", "Alan"], ["value", "Değer"]]],
  [
    "history",
    "personel-gorev-gecmisi",
    [
      NO,
      NAME,
      ["valid_from", "Başlangıç"],
      ["organization", "Organizasyon"],
      ["department", "Departman"],
      ["team", "Ekip"],
      ["position", "Pozisyon"],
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
      ["valid_from", "Geçerlilik başlangıcı"],
      ["pay_type", "Ücret tipi", PAY_TYPES],
      ["currency", "Para birimi"],
      ["net", "Net", decimal],
      ["gross", "Brüt", decimal],
    ],
  ],
  [
    "special",
    "personel-saglik",
    [
      NO,
      NAME,
      ["disability", "Engellilik", { none: "Yok", present: "Var" }],
      ["disability_rate", "Oran (%)"],
      ["blood_group", "Kan grubu"],
      ["health_check_date", "Sağlık muayenesi"],
    ],
  ],
  [
    "languages",
    "personel-diller",
    [NO, NAME, ["language", "Dil", LANGUAGES], ["level", "Seviye", LEVELS]],
  ],
  [
    "certificates",
    "personel-sertifikalar",
    [
      NO,
      NAME,
      ["certificate", "Sertifika"],
      ["issuer", "Veren kurum"],
      ["expires_on", "Geçerlilik"],
    ],
  ],
  [
    "employee_documents",
    "personel-belgeleri",
    [
      NO,
      NAME,
      ["kind", "Tür"],
      ["title", "Başlık"],
      ["valid_until", "Geçerlilik"],
      ["created_at", "Yüklenme"],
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
        "Metin",
        { special_data: "Özel nitelikli veri rızası", privacy_notice: "Aydınlatma metni" },
      ],
      ["version", "Sürüm"],
      [
        "source",
        "Kanal",
        { mobile: "Mobil uygulama", paper: "Kâğıt", online: "Uygulama ya da panel" },
      ],
      ["given_at", "Verildi"],
      ["withdrawn_at", "Geri çekildi"],
    ],
  ],
  [
    "discipline",
    "disiplin",
    [
      NO,
      NAME,
      ["kind", "Tür", DISCIPLINE_KINDS],
      ["issued_on", "Tarih"],
      ["ends_on", "Bitiş"],
      ["note", "Açıklama"],
    ],
  ],
  [
    "departments",
    "bolumler",
    [
      ["organization", "Organizasyon"],
      ["department", "Bölüm"],
      ["parent", "Bağlı olduğu bölüm"],
      ["manager", "Yönetici"],
    ],
  ],
  [
    "department_budgets",
    "bolum-butceleri",
    [
      ["department", "Bölüm"],
      ["amount", "Aylık bütçe (TL)"],
    ],
  ],
  [
    "absences",
    "devamsizlik",
    [
      ["employee_no", "Sicil"],
      ["kind", "Tür", ABSENCE_KINDS],
      ["from", "Başlangıç"],
      ["to", "Bitiş"],
    ],
  ],
  [
    "training_records",
    "egitimler",
    [
      ["employee_no", "Sicil"],
      ["training", "Eğitim"],
      ["completed_on", "Tamamlandı"],
      ["expires_on", "Geçerlilik sonu"],
    ],
  ],
  [
    "surveys",
    "anketler",
    [
      ["title", "Anket"],
      ["opened_on", "Açıldı"],
      ["closed_on", "Kapandı"],
      ["results", "Toplu sonuç"],
    ],
  ],
  [
    "performance",
    "performans",
    [
      ["period", "Dönem"],
      ["employee_no", "Sicil"],
      ["score", "Puan"],
      ["reason", "Kalibrasyon gerekçesi"],
      ["goals", "Hedefler"],
      ["reviews", "Değerlendirmeler"],
    ],
  ],
  [
    "positions",
    "pozisyonlar",
    [
      ["organization", "Organizasyon"],
      ["department", "Bölüm"],
      ["team", "Ekip"],
      ["position", "Pozisyon"],
      ["reports_to", "Bağlı olduğu pozisyon"],
      ["location", "Lokasyon"],
      ["headcount", "Kadro"],
    ],
  ],
  [
    "locations",
    "lokasyonlar",
    [
      ["organization", "Organizasyon"],
      ["location", "Lokasyon"],
    ],
  ],
  [
    "leave_balances",
    "izin-bakiyeleri",
    [
      NO,
      NAME,
      ["accrued", "Hak edilen"],
      ["adjusted", "Düzeltme"],
      ["used", "Kullanılan"],
      ["balance", "Kalan"],
    ],
  ],
  [
    "advances",
    "avanslar",
    [
      NO,
      NAME,
      ["advance", "Avans kimliği"],
      ["kind", "Tür", { salary: "Maaş", travel: "İş / seyahat" }],
      ["return_on", "Dönüş tarihi"],
      ["converted_on", "Maaş avansına dönüşüm"],
      ["doc_due_on", "Belge son günü"],
      ["doc_seen_at", "Belge görüldü"],
      ["amount", "Tutar"],
      ["installments", "Taksit sayısı"],
      [
        "status",
        "Durum",
        { approved: "Ödeme bekliyor", paid: "Kesiliyor", closed: "Kapandı", cancelled: "İptal" },
      ],
      ["paid_on", "Ödeme tarihi"],
      ["note", "Not"],
      ["created_at", "Kayıt"],
    ],
  ],
  [
    "advance_installments",
    "avans-taksitleri",
    [
      NO,
      ["advance", "Avans kimliği"],
      ["month", "Kesinti ayı"],
      ["amount", "Tutar"],
      ["deducted_on", "Kesildiği tarih"],
    ],
  ],
  [
    "advance_settlements",
    "avans-kapatmalari",
    [
      NO,
      ["advance", "Avans kimliği"],
      ["amount", "Sayılan tutar"],
      ["claimed", "Belge tutarı"],
      ["note", "Not"],
      ["created_at", "Kayıt"],
    ],
  ],
  [
    "leave_entries",
    "izin-hareketleri",
    [
      NO,
      NAME,
      ["kind", "Tür", { opening: "Başlangıç bakiyesi", adjust: "Düzeltme", used: "Kullanım" }],
      ["days", "Gün"],
      ["on_date", "Tarih"],
      ["note", "Not"],
    ],
  ],
  [
    "requests",
    "talepler",
    [
      ["request", "Talep no"],
      ["flow", "Akış"],
      NO,
      NAME,
      [
        "status",
        "Durum",
        {
          running: "İşleniyor",
          waiting: "Bekliyor",
          completed: "Tamamlandı",
          failed: "Hata",
          cancelled: "Geri çekildi",
        },
      ],
      [
        "outcome",
        "Sonuç",
        { approved: "Onaylandı", rejected: "Reddedildi", completed: "Tamamlandı" },
      ],
      ["started_at", "Başlangıç"],
      ["ended_at", "Bitiş"],
    ],
  ],
  [
    "request_fields",
    "talep-form-bilgileri",
    [
      ["request", "Talep no"],
      ["field", "Alan"],
      ["value", "Değer"],
    ],
  ],
  [
    "approvals",
    "onaylar",
    [
      ["request", "Talep no"],
      ["employee_no", "Onaylayan sicil"],
      ["name", "Onaylayan"],
      [
        "status",
        "Karar",
        {
          pending: "Bekliyor",
          approved: "Onaylandı",
          rejected: "Reddedildi",
          cancelled: "İptal edildi",
          escalated: "Üst onaya geçti",
        },
      ],
      ["comment", "Açıklama"],
      ["created_at", "Gönderildi"],
      ["decided_at", "Karar tarihi"],
    ],
  ],
  [
    "tasks",
    "akis-gorevleri",
    [
      ["request", "Talep no"],
      ["employee_no", "Sicil"],
      ["name", "Atanan"],
      ["kind", "Tür", { task: "Görev", ask: "Bilgi isteği" }],
      ["title", "Başlık"],
      ["note", "Açıklama"],
      ["answer", "Yanıt"],
      [
        "status",
        "Durum",
        {
          pending: "Bekliyor",
          done: "Tamamlandı",
          escalated: "Üst yöneticiye geçti",
          cancelled: "İptal edildi",
        },
      ],
      ["created_at", "Verildi"],
      ["done_at", "Tamamlandı"],
    ],
  ],
  [
    "announcements",
    "duyurular",
    [
      ["title", "Başlık"],
      ["kind", "Tür", KIND_LABEL],
      ["status", "Durum", STATUS_LABEL],
      [
        "audience",
        "Kime",
        Object.fromEntries(Object.entries(AUDIENCES).map(([k, v]) => [k, v.label])),
      ],
      ["published_at", "Yayın"],
      ["body", "Metin"],
    ],
  ],
  [
    "announcement_reads",
    "duyuru-okunma",
    [
      ["title", "Duyuru"],
      ["published_at", "Yayın"],
      NO,
      NAME,
      ["read_at", "Okudu"],
      ["acked_at", "Onayladı"],
    ],
  ],
  [
    "company_documents",
    "evrak",
    [
      ["title", "Evrak"],
      ["category", "Kategori"],
      ["description", "Açıklama"],
      ["status", "Durum", { active: "Yürürlükte", archived: "Arşivde" }],
      ["valid_until", "Geçerlilik"],
      ["version", "Sürüm"],
      ["note", "Sürüm notu"],
      ["created_at", "Yüklenme"],
    ],
  ],
  [
    "document_acks",
    "evrak-onaylari",
    [["title", "Evrak"], ["version", "Sürüm"], NO, NAME, ["acked_at", "Onay tarihi"]],
  ],
  [
    "assets",
    "zimmet-kalemleri",
    [
      ["tag", "Zimmet no"],
      ["asset", "Kalem"],
      ["category", "Kategori"],
      ["serial_no", "Seri no", asText],
      ["status", "Durum", { in_stock: "Depoda", assigned: "Zimmetli", retired: "Kullanım dışı" }],
      ["note", "Not"],
    ],
  ],
  [
    "asset_assignments",
    "zimmet-hareketleri",
    [
      ["tag", "Zimmet no"],
      ["asset", "Kalem"],
      NO,
      NAME,
      ["assigned_at", "Veriliş"],
      ["confirmed_at", "Teslim onayı"],
      ["returned_at", "İade"],
      ["note", "Not"],
      ["return_note", "İade notu"],
    ],
  ],
  [
    "checklist_tasks",
    "surecler",
    [
      ["kind", "Süreç", CHECKLIST_KIND],
      NO,
      NAME,
      ["anchor_on", "Süreç tarihi"],
      ["task", "Görev"],
      ["who", "Sorumlu", WHO_LABEL],
      ["assignee", "Atanan"],
      ["due_on", "Son gün"],
      ["done_at", "Tamamlandı"],
    ],
  ],
  [
    "policies",
    "yonetmelikler",
    [
      ["policy", "Yönetmelik"],
      ["version", "Sürüm"],
      ["status", "Durum", { draft: "Taslak", published: "Yayında", archived: "Arşivde" }],
      ["published_at", "Yayın"],
      ["body", "Metin"],
    ],
  ],
  [
    "policy_acks",
    "yonetmelik-onaylari",
    [["policy", "Yönetmelik"], ["version", "Sürüm"], NO, NAME, ["acked_at", "Onay tarihi"]],
  ],
  [
    "policy_parameters",
    "yonetmelik-parametreleri",
    [
      ["policy", "Yönetmelik"],
      ["version", "Sürüm"],
      ["code", "Kod"],
      ["label", "Parametre"],
      ["value", "Değer"],
      ["unit", "Birim"],
    ],
  ],
  [
    "legal_texts",
    "yasal-metinler",
    [
      ["kind", "Metin", LEGAL_TEXT_LABELS],
      ["version", "Sürüm"],
      ["published_at", "Yayın"],
      ["body", "Metin"],
    ],
  ],
];

const dateFmt = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", {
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
  if (s === "true" || s === "false") return s === "true" ? "Evet" : "Hayır";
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
