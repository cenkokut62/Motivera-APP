import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Activity,
  Archive,
  CalendarDays,
  ChartColumn,
  FileText,
  UsersRound,
  Wallet,
} from "@motivera/ui/icons";
import type { PermissionKey } from "@motivera/shared";
import { DISCIPLINE_KINDS } from "./discipline";
import { DOC_KINDS, kindLabel } from "./documents";
import { type ColumnKind, dayOf, type ReportRow } from "./report-filter";

export interface ReportColumn {
  key: string;
  label: string;
  kind: ColumnKind;
  /** Shown text of the stored codes of a choice. */
  options?: Record<string, string>;
  /** Person columns: the row's own person (found by search, not offered as a filter). */
  subject?: boolean;
  /** Person columns: where the row carries the person's card id. */
  idKey?: string;
  /** Person columns that may hold something else (a unit, a position): plain text when no card matches. */
  orText?: boolean;
  /** Shown where the row has no value. */
  blank?: string;
  /** Hidden until picked under "Sütunlar". */
  hidden?: boolean;
  /** Number columns in lira: filtered as money. */
  money?: boolean;
}

export interface ReportDef {
  id: string;
  title: string;
  about: string;
  permission: PermissionKey;
  rpc: string;
  file: string;
  /** Takes a date range (p_from, p_to). */
  range?: true;
  /** Sort that tells rows apart, so reading in pages never repeats or skips one; "!" means newest first. */
  order: string[];
  columns: ReportColumn[];
  figures: [label: string, value: (rows: ReportRow[]) => number][];
  chart: { title: string; key: string; sum?: string; only?: (row: ReportRow) => boolean };
}

export interface ReportGroup {
  name: string;
  icon: typeof Archive;
  ids: string[];
}

type Extra = Partial<ReportColumn>;
const col = (kind: ColumnKind) => (key: string, label: string, extra?: Extra) => ({
  key,
  label,
  kind,
  ...extra,
});
const person = col("person");
const pick = col("pick");
const text = col("text");
const date = col("date");
const number = col("number");

const sicil = text("employee_no", t("Sicil"));
const name = (key = "full_name") => person(key, t("Ad soyad"), { subject: true });
const department = pick("department", t("Bölüm", undefined, "department"));

const sum = (key: string) => (rows: ReportRow[]) =>
  Math.round(rows.reduce((n, r) => n + Number(r[key] ?? 0), 0) * 100) / 100;
const where =
  (key: string, ...values: string[]) =>
  (rows: ReportRow[]) =>
    rows.filter((r) => values.includes(String(r[key]))).length;
const employee = () => person("full_name", t("Ad soyad"), { subject: true, idKey: "employee_id" });
const validity = pick("validity", t("Geçerlilik"), {
  options: {
    valid: t("Geçerli"),
    expiring: t("30 gün içinde bitiyor"),
    expired: t("Süresi doldu"),
    none: t("Süresiz"),
  },
});
const advanceKind = pick("kind", t("Tür"), {
  options: { salary: t("Maaş"), travel: t("Seyahat"), emergency: t("Acil durum") },
});
const totalOf = (key: string, value: string) => (rows: ReportRow[]) =>
  sum("amount")(rows.filter((r) => r[key] === value));
const people = (rows: ReportRow[]) => new Set(rows.map((r) => r["employee_no"])).size;
const count = (rows: ReportRow[]) => rows.length;
/** Mean of the rows that carry a value; an empty cell is not a zero. */
const average = (key: string, only?: (row: ReportRow) => boolean) => (rows: ReportRow[]) => {
  const values = rows
    .filter((r) => r[key] != null && (!only || only(r)))
    .map((r) => Number(r[key]));
  return values.length
    ? Math.round((values.reduce((n, v) => n + v, 0) / values.length) * 10) / 10
    : 0;
};
const requestState = () =>
  pick("state", t("Sonuç"), {
    options: {
      waiting: t("Bekliyor"),
      approved: t("Onaylandı"),
      rejected: t("Reddedildi"),
      completed: t("Tamamlandı"),
      cancelled: t("Geri çekildi"),
      failed: t("Hata"),
    },
  });

export const REPORTS: ReportDef[] = [
  {
    id: "personel",
    title: t("Personel listesi"),
    about: t(
      "Herkes tek tabloda: bölüm, pozisyon, yönetici, durum ve tarihler. Maaş, banka ve kimlik bilgisi yoktur.",
    ),
    permission: "employees.view",
    rpc: "employee_report",
    file: "personel-listesi",
    order: ["full_name", "employee_no"],
    columns: [
      sicil,
      name(),
      department,
      pick("position_name", t("Pozisyon")),
      person("manager_name", t("Yönetici")),
      pick("status", t("Durum"), {
        options: {
          active: t("Çalışıyor"),
          on_leave: t("İzinde"),
          suspended: t("Askıda"),
          leaving: t("Ayrılıyor"),
          left: t("Ayrıldı"),
        },
      }),
      date("hire_date", t("İşe giriş")),
      date("leave_date", t("Ayrılış"), { hidden: true }),
      pick("contract_type", t("Sözleşme"), {
        options: {
          indefinite: t("Belirsiz süreli"),
          fixed_term: t("Belirli süreli"),
          part_time: t("Kısmi süreli"),
          intern: t("Stajyer"),
          consultant: t("Danışman"),
        },
      }),
      pick("work_mode", t("Çalışma şekli"), {
        options: {
          office: t("Ofis"),
          hybrid: t("Hibrit"),
          remote: t("Uzaktan"),
          field: t("Saha"),
        },
      }),
    ],
    figures: [
      [t("Kişi"), count],
      [t("Çalışıyor"), where("status", "active")],
      [t("İzinde"), where("status", "on_leave")],
      [t("Ayrılan"), where("status", "leaving", "left")],
    ],
    chart: { title: t("Bölüme göre kişi"), key: "department" },
  },
  {
    id: "hareket",
    title: t("İşe giriş ve ayrılış"),
    about: t("Seçilen tarihlerde işe başlayanlar ve ayrılanlar."),
    permission: "employees.view",
    rpc: "movement_report",
    range: true,
    file: "ise-giris-ve-ayrilis",
    order: ["moved_on!", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("position_name", t("Pozisyon")),
      pick("movement", t("Hareket"), { options: { hire: t("İşe giriş"), leave: t("Ayrılış") } }),
      date("moved_on", t("Tarih")),
    ],
    figures: [
      [t("İşe giriş"), where("movement", "hire")],
      [t("Ayrılış"), where("movement", "leave")],
    ],
    chart: { title: t("Bölüme göre hareket"), key: "department" },
  },
  {
    id: "belge",
    title: t("Personel belgeleri"),
    about: t("Karttaki belgeler ve geçerlilikleri. Yenilenen belgenin eskisi listelenmez."),
    permission: "employees.documents.view",
    rpc: "personnel_document_report",
    file: "personel-belgeleri",
    order: ["valid_until", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("kind", t("Belge türü"), {
        options: Object.fromEntries(DOC_KINDS.map((k) => [k, kindLabel(k)])),
      }),
      text("title", t("Başlık")),
      date("valid_until", t("Geçerlilik bitişi")),
      validity,
    ],
    figures: [
      [t("Belge"), count],
      [t("Süresi doldu"), where("validity", "expired")],
      [t("30 gün içinde bitiyor"), where("validity", "expiring")],
    ],
    chart: { title: t("Türe göre belge"), key: "kind" },
  },
  {
    id: "sertifika",
    title: t("Sertifikalar"),
    about: t("Kimde hangi sertifika var, hangisinin yenilenmesi gerekiyor."),
    permission: "employees.view",
    rpc: "certificate_report",
    file: "sertifikalar",
    order: ["expires_on", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("name", t("Sertifika")),
      text("issuer", t("Veren kurum")),
      date("expires_on", t("Geçerlilik bitişi")),
      validity,
    ],
    figures: [
      [t("Sertifika"), count],
      [t("Süresi doldu"), where("validity", "expired")],
      [t("30 gün içinde bitiyor"), where("validity", "expiring")],
    ],
    chart: { title: t("Sertifikaya göre kişi"), key: "name" },
  },
  {
    id: "gunler",
    title: t("Doğum günü ve yıl dönümü"),
    about: t(
      "Herkesin sıradaki günü. Doğum yılı ve yaş gösterilmez. Doğum günleri için kişisel bilgi yetkisi gerekir.",
    ),
    permission: "employees.view",
    rpc: "special_days_report",
    file: "ozel-gunler",
    order: ["next_on", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("kind", t("Gün"), {
        options: { birthday: t("Doğum günü"), anniversary: t("İş yıl dönümü") },
      }),
      date("next_on", t("Sıradaki tarih")),
      number("years", t("Yıl")),
    ],
    figures: [
      [t("Doğum günü"), where("kind", "birthday")],
      [t("İş yıl dönümü"), where("kind", "anniversary")],
    ],
    chart: { title: t("Bölüme göre gün"), key: "department" },
  },
  {
    id: "kadro",
    title: t("Kadro dağılımı"),
    about: t("Bölüm, pozisyon ve lokasyona göre çalışan sayısı. Ayrılanlar sayılmaz."),
    permission: "employees.view",
    rpc: "headcount_report",
    file: "kadro-dagilimi",
    order: ["department", "position_name", "id"],
    columns: [
      department,
      pick("position_name", t("Pozisyon")),
      pick("location", t("Lokasyon")),
      number("people", t("Kişi")),
    ],
    figures: [
      [t("Kişi"), sum("people")],
      [t("Satır"), count],
    ],
    chart: { title: t("Bölüme göre kişi"), key: "department", sum: "people" },
  },
  {
    id: "izin",
    title: t("Yıllık izin bakiyeleri"),
    about: t("Çalışanların kazandığı, kullandığı ve kalan yıllık izin günleri."),
    permission: "employees.leave.view",
    rpc: "leave_report",
    file: "izin-bakiyeleri",
    order: ["full_name", "employee_no"],
    columns: [
      sicil,
      name(),
      department,
      date("hire_date", t("İşe giriş")),
      number("accrued", t("Hak edilen")),
      number("adjusted", t("Düzeltme")),
      number("used", t("Kullanılan")),
      number("balance", t("Kalan")),
      date("next_accrual_on", t("Sonraki hak")),
    ],
    figures: [
      [t("Kişi"), count],
      [t("Kalan gün"), sum("balance")],
      [t("Kullanılan gün"), sum("used")],
    ],
    chart: { title: t("Bölüme göre kalan gün"), key: "department", sum: "balance" },
  },
  {
    id: "izin-kullanim",
    title: t("İzin kullanımı"),
    about: t(
      "Seçilen tarihlere denk gelen onaylanmış izinler: yıllık, mazeret, ücretsiz ve firmanızın diğer izin akışları. Gün sayısı talebin tamamı içindir.",
    ),
    permission: "employees.leave.view",
    rpc: "leave_usage_report",
    range: true,
    file: "izin-kullanimi",
    order: ["from_date!", "full_name", "employee_no", "flow_name", "approved_at"],
    columns: [
      sicil,
      name(),
      department,
      pick("flow_name", t("İzin")),
      date("from_date", t("Başlangıç")),
      date("to_date", t("Bitiş")),
      number("days", t("İş günü")),
      date("approved_at", t("Onay tarihi")),
    ],
    figures: [
      [t("İzin"), count],
      [t("Kişi"), people],
      [t("İş günü"), sum("days")],
    ],
    chart: { title: t("İzin türüne göre gün"), key: "flow_name", sum: "days" },
  },
  {
    id: "devamsizlik",
    title: t("Devamsızlık"),
    about: t(
      "Elle işlenen gelmeme, geç gelme ve erken çıkma kayıtları. İzinler bu listede yoktur.",
    ),
    permission: "employees.leave.view",
    rpc: "absence_report",
    range: true,
    file: "devamsizlik",
    order: ["from_date!", "full_name", "employee_no", "kind"],
    columns: [
      sicil,
      name(),
      department,
      pick("kind", t("Tür"), {
        options: { no_show: t("Gelmedi"), late: t("Geç geldi"), left_early: t("Erken çıktı") },
      }),
      date("from_date", t("Başlangıç")),
      date("to_date", t("Bitiş")),
    ],
    figures: [
      [t("Kayıt"), count],
      [t("Kişi"), people],
      [t("Gelmedi"), where("kind", "no_show")],
      [t("Geç geldi"), where("kind", "late")],
    ],
    chart: { title: t("Bölüme göre kayıt"), key: "department" },
  },
  {
    id: "avans",
    title: t("Avanslar"),
    about: t("Onaylanan, ödenen ve kapanan avanslar; kalan tutar."),
    permission: "advances.view",
    rpc: "advance_report",
    file: "avanslar",
    order: ["created_at!", "id"],
    columns: [
      sicil,
      person("name", t("Ad soyad"), { subject: true, idKey: "employee_id" }),
      department,
      pick("kind", t("Tür"), {
        options: { salary: t("Maaş"), travel: t("Seyahat"), emergency: t("Acil durum") },
      }),
      number("amount", t("Tutar (TL)"), { money: true }),
      number("installments", t("Taksit")),
      pick("status", t("Durum"), {
        options: {
          approved: t("Ödenecek"),
          paid: t("Ödendi"),
          closed: t("Kapandı"),
          cancelled: t("İptal"),
        },
      }),
      date("paid_on", t("Ödeme tarihi")),
      number("remaining", t("Kalan"), { money: true }),
    ],
    figures: [
      [t("Avans"), count],
      [t("Toplam tutar (TL)"), sum("amount")],
      [t("Kalan (TL)"), sum("remaining")],
    ],
    chart: { title: t("Türe göre tutar (TL)"), key: "kind", sum: "amount" },
  },
  {
    id: "taksit",
    title: t("Avans taksitleri ve mahsup"),
    about: t(
      "Hangi ay ne kadar kesilecek, neler kesildi ve neler masraf ya da nakit iadeyle kapatıldı.",
    ),
    permission: "advances.view",
    rpc: "installment_report",
    file: "avans-taksitleri",
    order: ["due_on!", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      advanceKind,
      pick("line", t("Satır türü"), {
        options: { installment: t("Taksit"), settlement: t("Mahsup") },
      }),
      date("due_on", t("Vade")),
      number("amount", t("Tutar (TL)"), { money: true }),
      date("done_on", t("Kesinti tarihi")),
      pick("state", t("Durum"), {
        options: { due: t("Bekliyor"), deducted: t("Kesildi"), settled: t("Mahsup edildi") },
      }),
    ],
    figures: [
      [t("Satır"), count],
      [t("Bekleyen (TL)"), totalOf("state", "due")],
      [t("Kesilen (TL)"), totalOf("state", "deducted")],
      [t("Mahsup (TL)"), totalOf("state", "settled")],
    ],
    chart: { title: t("Bölüme göre tutar (TL)"), key: "department", sum: "amount" },
  },
  {
    id: "tutar",
    title: t("Avans ve masraf talepleri"),
    about: t("Seçilen tarihlerde açılan, formunda tutar olan bütün talepler ve sonuçları."),
    permission: "flows.view",
    rpc: "money_request_report",
    range: true,
    file: "avans-masraf-talepleri",
    order: ["started_at!", "employee_no", "field_label", "flow_name", "detail", "amount"],
    columns: [
      date("started_at", t("Talep tarihi")),
      sicil,
      name(),
      department,
      pick("flow_name", t("Talep")),
      pick("detail", t("Tür")),
      pick("field_label", t("Tutar alanı"), { hidden: true }),
      number("amount", t("Tutar (TL)"), { money: true }),
      requestState(),
      date("ended_at", t("Sonuç tarihi")),
    ],
    figures: [
      [t("Talep"), count],
      [t("Toplam tutar (TL)"), sum("amount")],
      [t("Bekliyor"), where("state", "waiting")],
    ],
    chart: { title: t("Talebe göre tutar (TL)"), key: "flow_name", sum: "amount" },
  },
  {
    id: "butce",
    title: t("Bölüm bütçesi kullanımı"),
    about: t(
      "Masraf bütçesinin ne kadarı kullanıldı. Geçmiş aylar da bugünkü bütçeyle karşılaştırılır.",
    ),
    permission: "org.edit",
    rpc: "department_budget_report",
    range: true,
    file: "bolum-butcesi",
    order: ["month!", "department"],
    columns: [
      col("month")("month", t("Ay")),
      department,
      number("budget", t("Bütçe (TL)"), { money: true }),
      number("approved", t("Onaylanan"), { money: true }),
      number("waiting", t("Onay bekleyen"), { money: true }),
      number("remaining", t("Kalan"), { money: true }),
    ],
    figures: [
      [t("Bütçe (TL)"), sum("budget")],
      [t("Onaylanan"), sum("approved")],
      [t("Onay bekleyen"), sum("waiting")],
      [t("Kalan"), sum("remaining")],
    ],
    chart: { title: t("Bölüme göre onaylanan (TL)"), key: "department", sum: "approved" },
  },
  {
    id: "zimmet",
    title: t("Zimmet durumu"),
    about: t("Her kalem, kimin üzerinde olduğu ve teslim onayı."),
    permission: "assets.manage",
    rpc: "list_assets",
    file: "zimmet-durumu",
    order: ["tag", "id"],
    columns: [
      text("tag", t("Zimmet no")),
      text("name", t("Kalem")),
      pick("category", t("Kategori")),
      text("serial_no", t("Seri no")),
      pick("status", t("Durum"), {
        options: { in_stock: t("Depoda"), assigned: t("Zimmetli"), retired: t("Kullanım dışı") },
      }),
      person("holder_name", t("Kimde"), { idKey: "holder_id" }),
      date("assigned_at", t("Veriliş")),
      date("confirmed_at", t("Teslim onayı")),
    ],
    figures: [
      [t("Kalem"), count],
      [t("Zimmetli"), where("status", "assigned")],
      [t("Depoda"), where("status", "in_stock")],
    ],
    chart: { title: t("Kategoriye göre kalem"), key: "category" },
  },
  {
    id: "evrak",
    title: t("Evrak onayları"),
    about: t("Onay isteyen her evrak için kimin onayladığı, kimin onaylamadığı."),
    permission: "documents.manage",
    rpc: "document_ack_departments",
    file: "evrak-onaylari",
    order: ["title", "full_name", "employee_no", "version", "acked_at"],
    columns: [
      pick("title", t("Evrak")),
      text("version", t("Sürüm")),
      sicil,
      name(),
      department,
      // Filled from acked_at when the rows are read.
      pick("ack", t("Durum"), { options: { yes: t("Onayladı"), no: t("Onaylamadı") } }),
      date("acked_at", t("Onay tarihi")),
    ],
    figures: [
      [t("Satır"), count],
      [t("Onayladı"), where("ack", "yes")],
      [t("Onaylamadı"), where("ack", "no")],
    ],
    chart: {
      title: t("Onaylamayanlar, evraka göre"),
      key: "title",
      only: (r) => r["ack"] === "no",
    },
  },
  {
    id: "zimmet-gecmis",
    title: t("Zimmet geçmişi"),
    about: t("Seçilen tarihlerde kimin üzerinde hangi kalem vardı: veriliş, teslim onayı ve iade."),
    permission: "assets.manage",
    rpc: "asset_history_report",
    range: true,
    file: "zimmet-gecmisi",
    order: ["assigned_at!", "tag", "id"],
    columns: [
      text("tag", t("Zimmet no")),
      text("name", t("Kalem")),
      pick("category", t("Kategori")),
      sicil,
      person("holder_name", t("Kimde"), { idKey: "employee_id" }),
      department,
      date("assigned_at", t("Veriliş")),
      date("confirmed_at", t("Teslim onayı")),
      date("returned_at", t("İade")),
    ],
    figures: [
      [t("Kayıt"), count],
      [t("Kişi"), people],
    ],
    chart: { title: t("Kategoriye göre kayıt"), key: "category" },
  },
  {
    id: "kullanici",
    title: t("Panel kullanıcıları ve roller"),
    about: t("Panele kimin, hangi rol ve kapsamla girebildiği."),
    permission: "members.view",
    rpc: "panel_user_report",
    file: "panel-kullanicilari",
    order: ["full_name", "role_name", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("role_name", t("Rol")),
      pick("scope", t("Kapsam"), {
        options: {
          tenant: t("Tüm firma"),
          organization: t("Organizasyon"),
          location: t("Lokasyon"),
          department: t("Bölüm", undefined, "department"),
          team: t("Ekip"),
          own_team: t("Kendi ekibi"),
        },
      }),
      date("assigned_on", t("Atama tarihi")),
    ],
    figures: [
      [t("Kişi"), (rows) => new Set(rows.map((r) => r["user_id"])).size],
      [t("Rol ataması"), count],
    ],
    chart: { title: t("Role göre kişi"), key: "role_name" },
  },
  {
    id: "talep",
    title: t("Tüm talepler"),
    about: t("Seçilen tarihlerde kişilerin açtığı talepler ve sonuçları. Form içeriği yoktur."),
    permission: "flows.view",
    rpc: "request_report",
    range: true,
    file: "talepler",
    order: ["started_at!", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("flow_name", t("Talep")),
      requestState(),
      date("started_at", t("Talep tarihi")),
      date("ended_at", t("Sonuç tarihi")),
    ],
    figures: [
      [t("Talep"), count],
      [t("Bekliyor"), where("state", "waiting")],
      [t("Onaylandı"), where("state", "approved")],
      [t("Reddedildi"), where("state", "rejected")],
    ],
    chart: { title: t("Talebe göre adet"), key: "flow_name" },
  },
  {
    id: "onay",
    title: t("Onay süreleri"),
    about: t(
      "Seçilen tarihlerde istenen onaylar: kimde, ne kadar bekledi. Süre takvim saatidir; otomatik ve aktarılan adımlarda süre yoktur.",
    ),
    permission: "flows.view",
    rpc: "approval_time_report",
    range: true,
    file: "onay-sureleri",
    order: ["asked_at!", "id"],
    columns: [
      sicil,
      person("full_name", t("Onaylayan"), { subject: true, idKey: "employee_id" }),
      department,
      pick("flow_name", t("Talep")),
      person("requester_name", t("Talep eden")),
      pick("state", t("Durum"), {
        options: {
          waiting: t("Bekliyor"),
          approved: t("Onaylandı"),
          rejected: t("Reddedildi"),
          escalated: t("Üste aktarıldı"),
          auto: t("Otomatik"),
          cancelled: t("İptal"),
        },
      }),
      date("asked_at", t("İstendi")),
      date("decided_at", t("Sonuç tarihi")),
      number("hours", t("Süre (saat)")),
    ],
    figures: [
      [t("Adım"), count],
      [t("Bekliyor"), where("state", "waiting")],
      [
        t("Ortalama karar (saat)"),
        average("hours", (r) => r["state"] === "approved" || r["state"] === "rejected"),
      ],
    ],
    chart: {
      title: t("Bekleyen adım, onaylayana göre"),
      key: "full_name",
      only: (r) => r["state"] === "waiting",
    },
  },
  {
    id: "gorev",
    title: t("Süreç görevleri"),
    about: t(
      "İşe giriş ve ayrılış listelerindeki görevler: açık listeler ve son 60 günde kapananlar.",
    ),
    permission: "checklists.manage",
    rpc: "checklist_task_report",
    file: "surec-gorevleri",
    order: ["due_on", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("kind", t("Süreç"), {
        options: { onboarding: t("İşe giriş"), offboarding: t("İşten ayrılış") },
      }),
      text("title", t("Görev")),
      pick("who", t("Sorumlu rolü"), {
        options: {
          hr: t("Süreç yetkilileri"),
          manager: t("Yöneticisi"),
          person: t("Kişinin kendisi"),
          head: t("Birim yöneticisi"),
          unit: t("Birim"),
          position: t("Pozisyon"),
          employee: t("Kişi"),
        },
      }),
      person("owner_name", t("Sorumlu"), { orText: true }),
      pick("state", t("Durum"), {
        options: {
          open: t("Açık"),
          overdue: t("Gecikmiş"),
          done: t("Tamamlandı"),
          not_done: t("Yapılmadan kapandı"),
        },
      }),
      date("due_on", t("Son tarih")),
    ],
    figures: [
      [t("Görev"), count],
      [t("Tamamlandı"), where("state", "done")],
      [t("Gecikmiş"), where("state", "overdue")],
    ],
    chart: {
      title: t("Gecikmiş görev, bölüme göre"),
      key: "department",
      only: (r) => r["state"] === "overdue",
    },
  },
  {
    id: "duyuru",
    title: t("Duyuru okunma"),
    about: t(
      "Seçilen tarihlerde yayınlanan duyuruları kim okudu. Sonradan katılanlar sayılara girmez.",
    ),
    permission: "announcements.manage",
    rpc: "announcement_read_report",
    range: true,
    file: "duyuru-okunma",
    order: ["read_at!", "published_on!", "id"],
    columns: [
      pick("title", t("Duyuru")),
      date("published_on", t("Yayın tarihi")),
      sicil,
      employee(),
      department,
      pick("state", t("Durum"), {
        options: {
          acked: t("Onayladı"),
          read: t("Okudu"),
          unread: t("Okumadı"),
          late: t("Sonradan katıldı"),
        },
      }),
      date("read_at", t("Okuma tarihi")),
      date("acked_at", t("Onay tarihi")),
    ],
    figures: [
      [t("Alıcı"), where("state", "acked", "read", "unread")],
      [t("Okudu"), where("state", "acked", "read")],
      [t("Okumadı"), where("state", "unread")],
    ],
    chart: {
      title: t("Okumayanlar, duyuruya göre"),
      key: "title",
      only: (r) => r["state"] === "unread",
    },
  },
  {
    id: "anket",
    title: t("Anket katılımı"),
    about: t(
      "Kişi gösterilmez. Bölüm, anket kapandıktan sonra ve en az beş yanıt varsa ayrılır; diğerleri tek satırdadır.",
    ),
    permission: "surveys.manage",
    rpc: "survey_participation_report",
    file: "anket-katilimi",
    order: ["opened_on!", "id"],
    columns: [
      pick("title", t("Anket")),
      date("opened_on", t("Açılış")),
      pick("department", t("Bölüm", undefined, "department"), { blank: t("Bölüm ayrımı yok") }),
      number("asked", t("Davet edilen")),
      number("answered", t("Yanıtlayan")),
      number("rate", t("Katılım %")),
    ],
    figures: [
      [t("Davet edilen"), sum("asked")],
      [t("Yanıtlayan"), sum("answered")],
      [
        t("Katılım %"),
        (rows) => {
          const asked = sum("asked")(rows);
          return asked ? Math.min(100, Math.round((sum("answered")(rows) / asked) * 100)) : 0;
        },
      ],
    ],
    chart: { title: t("Ankete göre yanıt"), key: "title", sum: "answered" },
  },
  {
    id: "yonetmelik",
    title: t("Yönetmelik onayları"),
    about: t("Onay isteyen yönetmeliklerin yayındaki sürümünü kim onayladı."),
    permission: "policies.manage",
    rpc: "policy_ack_overview",
    file: "yonetmelik-onaylari",
    order: ["acked_at!", "title", "employee_no", "id"],
    columns: [
      pick("title", t("Yönetmelik")),
      text("version", t("Sürüm")),
      sicil,
      employee(),
      department,
      pick("state", t("Durum"), { options: { acked: t("Onayladı"), waiting: t("Bekliyor") } }),
      date("acked_at", t("Onay tarihi")),
    ],
    figures: [
      [t("Satır"), count],
      [t("Onayladı"), where("state", "acked")],
      [t("Bekliyor"), where("state", "waiting")],
    ],
    chart: {
      title: t("Bekleyenler, yönetmeliğe göre"),
      key: "title",
      only: (r) => r["state"] === "waiting",
    },
  },
  {
    id: "egitim",
    title: t("Eğitim kayıtları"),
    about: t("Her kişinin her eğitimdeki son tamamlaması ve geçerliliği."),
    permission: "employees.training.view",
    rpc: "training_record_report",
    file: "egitim-kayitlari",
    order: ["completed_on!", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("training", t("Eğitim")),
      date("completed_on", t("Tamamlanma")),
      date("expires_on", t("Geçerlilik bitişi")),
      validity,
    ],
    figures: [
      [t("Kayıt"), count],
      [t("Süresi doldu"), where("validity", "expired")],
      [t("30 gün içinde bitiyor"), where("validity", "expiring")],
    ],
    chart: { title: t("Eğitime göre kişi"), key: "training" },
  },
  {
    id: "performans",
    title: t("Performans değerlendirme"),
    about: t(
      "Dönem puanları. Kendi puanınız sonuçlar paylaşılınca, ekibinizinki kalibrasyondan itibaren görünür.",
    ),
    permission: "performance.manage",
    rpc: "performance_report",
    file: "performans",
    order: ["period", "employee_no", "id"],
    columns: [
      pick("period", t("Dönem")),
      pick("stage", t("Aşama"), {
        options: {
          goals: t("Hedefler"),
          review: t("Değerlendirme"),
          calibration: t("Kalibrasyon"),
          shared: t("Paylaşıldı"),
        },
      }),
      sicil,
      employee(),
      department,
      person("manager_name", t("Yönetici")),
      number("score", t("Puan")),
    ],
    figures: [
      [t("Kişi"), people],
      [t("Puanı görünen"), (rows) => rows.filter((r) => r["score"] != null).length],
      [t("Ortalama puan"), average("score")],
    ],
    chart: { title: t("Döneme göre kişi"), key: "period" },
  },
  {
    id: "disiplin",
    title: t("Disiplin kayıtları"),
    about: t("Dosyalar ve elle girilen kayıtlar. Olay, savunma ve not metinleri yoktur."),
    permission: "employees.discipline.view",
    rpc: "discipline_report",
    file: "disiplin-kayitlari",
    order: ["incident_on!", "employee_no", "id"],
    columns: [
      sicil,
      employee(),
      department,
      pick("stage", t("Aşama"), {
        options: {
          open: t("Tutanak tutuldu"),
          defence_requested: t("Savunma bekleniyor"),
          defence_done: t("Karar bekliyor"),
          decided: t("Tebliğ edilecek"),
          served: t("Tebliğ edildi"),
          cancelled: t("İptal edildi"),
          recorded: t("Elle kayıt"),
        },
      }),
      pick("kind", t("Ceza türü"), { options: DISCIPLINE_KINDS }),
      date("incident_on", t("Olay tarihi")),
      date("decided_on", t("Karar tarihi")),
      date("served_on", t("Tebliğ tarihi")),
    ],
    figures: [
      [t("Kayıt"), count],
      [t("Açık dosya"), where("stage", "open", "defence_requested", "defence_done", "decided")],
    ],
    chart: { title: t("Bölüme göre kayıt"), key: "department" },
  },
];

export const GROUPS: ReportGroup[] = [
  {
    name: t("Personel ve organizasyon"),
    icon: UsersRound,
    ids: ["personel", "hareket", "belge", "sertifika", "gunler", "kadro", "butce"],
  },
  { name: t("İzin ve devam"), icon: CalendarDays, ids: ["izin", "izin-kullanim", "devamsizlik"] },
  { name: t("Para"), icon: Wallet, ids: ["avans", "taksit", "tutar"] },
  { name: t("Onay ve süreçler"), icon: Activity, ids: ["talep", "onay", "gorev"] },
  { name: t("İletişim ve evrak"), icon: FileText, ids: ["duyuru", "anket", "evrak", "yonetmelik"] },
  { name: t("Gelişim ve uyum"), icon: ChartColumn, ids: ["egitim", "performans", "disiplin"] },
  { name: t("Zimmet ve yönetim"), icon: Archive, ids: ["zimmet", "zimmet-gecmis", "kullanici"] },
];

const dayFmt = new Intl.DateTimeFormat(dateLocale());
const monthFmt = new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" });
const numberFmt = new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 2 });
// A plain date as it is, a time as the instant it is.
export const asDate = (v: unknown) =>
  new Date(String(v).length > 10 ? String(v) : `${String(v)}T00:00:00`);
export const formatNumber = (n: number) => numberFmt.format(n);
export const formatDay = (v: unknown) => dayFmt.format(asDate(v));

/** The text of a cell as it is read on screen and in files. */
export function shown(column: ReportColumn, row: ReportRow): string {
  const v = row[column.key];
  if (v === null || v === undefined || v === "") return column.blank ?? "";
  if (column.options) return column.options[String(v)] ?? String(v);
  if (column.kind === "date") return formatDay(v);
  if (column.kind === "month") return monthFmt.format(asDate(v));
  if (column.kind === "number") return formatNumber(Number(v));
  return String(v);
}

/** CSV keeps numbers ungrouped with a decimal comma, so Excel reads them as numbers. */
export const csvValue = (column: ReportColumn, row: ReportRow) =>
  column.kind === "number" ? String(row[column.key] ?? "").replace(".", ",") : shown(column, row);

/** A number stays a number and a date a date, so the sheet can sum and sort them. */
export function excelCell(column: ReportColumn, row: ReportRow) {
  const v = row[column.key];
  if (v === null || v === undefined || v === "")
    return column.blank ? { value: column.blank, type: String } : null;
  if (column.kind === "number") return { value: Number(v), type: Number };
  if (column.kind === "date" || column.kind === "month") {
    const [y, m, d] = dayOf(v).split("-").map(Number) as [number, number, number];
    // The library writes the UTC day.
    return {
      value: new Date(Date.UTC(y, m - 1, d)),
      type: Date,
      format: column.kind === "month" ? "mm.yyyy" : "dd.mm.yyyy",
    };
  }
  return { value: shown(column, row), type: String };
}
