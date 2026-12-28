import { phrase } from "./say";

/** One audit_log row as a screen reads it. The values (old_data, new_data) are closed to clients. */
export interface AuditRow {
  id: number;
  created_at: string;
  actor_user_id: string | null;
  action: string;
  table_name: string;
  /** detail -> 'field' (reveal), 'changed' (redacted changes), 'sensitive' and 'files' (export). */
  field?: string | string[] | null;
  changed?: string[] | null;
  sensitive?: boolean | null;
  files?: number | null;
}

/** The columns of an AuditRow, for the query on audit_log. */
export const AUDIT_COLUMNS =
  "id, created_at, actor_user_id, action, table_name, field:detail->field, changed:detail->changed, sensitive:detail->sensitive, files:detail->files";

/** What a screen asks for; empty parts do not narrow. */
export interface AuditFilter {
  actions?: readonly string[];
  /** User ids, or null for rows written by the system. */
  actors?: readonly string[] | null;
  /** ISO times: from included, until not. */
  from?: string;
  until?: string;
}

/** One row of rpc audit_people: name is null for Motivera staff when a firm asks. */
export interface AuditPerson {
  user_id: string;
  name: string | null;
  hq: boolean;
}

export interface AuditEntry extends AuditRow {
  /** Rows written by the same action in one transaction. */
  count: number;
}

export const AUDIT_ACTIONS: Record<string, string> = {
  insert: "Eklendi",
  update: "Değiştirildi",
  delete: "Silindi",
  reveal: "Görüntülendi",
  export: "Veri kopyası indirildi",
  view: "Sayfa açıldı",
};

export const AUDIT_TABLES: Record<string, string> = {
  tenants: "Firma ayarları",
  tenant_list: "Firma listesi",
  tenant_invites: "Firma daveti",
  tenant_notes: "Firma hakkında ekip içi not",
  auto_assign_settings: "Otomatik sorumlu atama",
  automation_rules: "Otomasyon kuralı",
  firm_email_templates: "Firma e-posta şablonu",
  system_announcements: "Firmalara duyuru",
  security_blocks: "Güvenlik engeli",
  email_template_versions: "Sistem e-postası metni",
  mobile_app_versions: "Mobil sürüm ayarı",
  mobile_releases: "Mağazada yayında işareti",
  tenant_profiles: "Firma profili",
  tenant_document_styles: "Belge tasarımı",
  tenant_members: "Panel yetkilisi",
  owner_transfers: "Firma sahipliği devir isteği",
  two_factor: "İki adımlı doğrulama",
  tenant_owner: "Firma sahipliği",
  tenant_subscriptions: "Abonelik",
  tenant_legal_texts: "Yasal metin",
  roles: "Rol",
  role_permissions: "Rol yetkisi",
  role_assignments: "Rol ataması",
  organizations: "Organizasyon",
  locations: "Lokasyon",
  departments: "Bölüm",
  department_budgets: "Bölüm masraf bütçesi",
  teams: "Ekip",
  positions: "Pozisyon",
  employees: "Personel kartı",
  account_deletions: "Hesap silme talebi",
  employee_personal: "Kişisel bilgiler",
  employee_secure: "Kimlik ve banka bilgisi",
  employee_salaries: "Maaş",
  employee_special: "Sağlık ve özel bilgiler",
  employee_consents: "Rıza ve onay kaydı",
  employee_discipline: "Disiplin kaydı",
  employee_history: "Görev geçmişi",
  employee_languages: "Dil bilgisi",
  employee_certificates: "Sertifika",
  employee_documents: "Personel belgesi",
  custom_fields: "Özel alan",
  flows: "Akış",
  flow_versions: "Akış sürümü",
  webhook_endpoints: "Webhook adresi",
  policies: "Yönetmelik",
  policy_versions: "Yönetmelik sürümü",
  policy_parameters: "Yönetmelik parametresi",
  policy_parameter_overrides: "Organizasyona özel parametre",
  work_calendars: "Çalışma takvimi",
  holidays: "Resmi tatil",
  flow_templates: "Akış şablonu",
  policy_templates: "Yönetmelik şablonu",
  sector_departments: "Sektör departman önerisi",
  discipline_cases: "Disiplin dosyası",
  perf_periods: "Performans dönemi",
  perf_goals: "Performans hedefi",
  perf_participants: "Performans kaydı",
  perf_reviews: "Performans değerlendirmesi",
  perf_peers: "Performans görüş verenleri",
  calendar_exceptions: "Takvim istisnası",
  leave_entries: "İzin hareketi",
  absences: "Devamsızlık",
  training_records: "Eğitim katılımı",
  api_keys: "API anahtarı",
  company_documents: "Evrak",
  document_versions: "Evrak sürümü",
  document_acks: "Evrak onayı",
  policy_acks: "Yönetmelik onayı",
  assets: "Zimmet kalemi",
  asset_assignments: "Zimmet kaydı",
  advances: "Avans",
  advance_installments: "Avans taksiti",
  advance_documents: "Avans belgesi",
  advance_settlements: "Avans kapatma",
  hq_staff: "HQ ekibi",
  system_job: "Zamanlanmış iş",
  hq_roles: "HQ rolü",
  hq_role_permissions: "HQ rol yetkisi",
  hq_role_assignments: "HQ rol ataması",
  plans: "Paket",
  bank_accounts: "Banka hesabı",
  support_auto_messages: "Otomatik destek mesajı",
  support_reply_templates: "Şablon destek yanıtı",
  support_settings: "Destek ayarları",
  role_templates: "Hazır rol şablonu",
  checklist_templates: "Süreç listesi ayarı",
  checklist_template_items: "Süreç şablonu maddesi",
  checklist_runs: "Süreç",
  checklist_tasks: "Süreç görevi",
  checklist_task_comments: "Süreç görevi yorumu",
  saved_reports: "Kayıtlı rapor",
  announcements: "Duyuru",
  announcement_polls: "Duyuru anketi",
  announcement_targets: "Duyuru hedefi",
  announcement_files: "Duyuru dosyası",
  announcement_links: "Duyuru bağlantısı",
  celebration_settings: "Kutlama ayarları",
  cost_centers: "Masraf merkezi",
  salary_bands: "Ücret bandı",
  document_targets: "Evrak hedefi",
  panel_page: "Panel sayfası",
};

/** Pages of the firm panel by address, as support_page_view stores them. */
const PANEL_PAGES: Record<string, string> = {
  "genel-bakis": "Genel bakış",
  talepler: "Talepler",
  onaylar: "Onay kutusu",
  duyurular: "Duyurular",
  surecler: "Süreçler",
  evrak: "Evrak",
  zimmet: "Zimmet",
  personel: "Personel",
  organizasyon: "Organizasyon",
  "izin-takvimi": "İzin takvimi",
  raporlar: "Raporlar",
  yonetmelikler: "Yönetmelikler",
  akislar: "Akışlar",
  takvim: "Çalışma takvimi",
  disiplin: "Disiplin",
  firma: "Firma profili",
  roller: "Roller ve yetkiler",
  "yasal-metinler": "Yasal metinler",
  denetim: "Denetim kayıtları",
};

/** A visit of the Motivera team to a firm's panel (rpc support_access). */
export interface SupportSessionInfo {
  id: string;
  name: string;
  reason: string;
  started_at: string;
  /** When it ended, or when it ends at the latest. */
  ends_at: string;
  open: boolean;
  actions: number;
  views: number;
}
export interface SupportAccess {
  /** Until when the firm lets the team in; null: closed. */
  until: string | null;
  sessions: SupportSessionInfo[];
}

const FIELDS: Record<string, string> = {
  national_id: "TCKN",
  iban: "IBAN",
  salary: "Maaş geçmişi",
  special: "Sağlık ve özel bilgiler",
  discipline: "Açıklama",
};

/** Performance rows name what changed; a competency keeps the name the firm gave it. */
const PERF_FIELDS: Record<string, string> = {
  stage: "Aşama",
  goal: "Hedef",
  goals: "Hedefler",
  comment: "Yorum",
  exempt_goals: "Hedeften muafiyet",
  manager_employee_id: "Değerlendirici",
  calibrated_score: "Düzeltilen puan",
  calibration_reason: "Gerekçe",
  plan: "Gelişim planı",
  peers: "Görüş verenler",
};

/** Extra line under a row; empty when there is nothing to add. */
export function auditDetail(r: AuditEntry): string {
  if (r.table_name === "tenant_list") return phrase("{count} firma", { count: r.files ?? 0 });
  if (r.action === "export")
    return [
      r.sensitive ? phrase("Hassas bilgiler dahil") : phrase("Hassas bilgiler hariç"),
      phrase("{count} dosya", { count: r.files ?? 0 }),
    ].join(", ");
  if (r.action === "reveal")
    return [r.field ?? []]
      .flat()
      .map((f) => (FIELDS[f] ? phrase(FIELDS[f]) : f))
      .join(", ");
  if (r.action === "view")
    return [r.field ?? []]
      .flat()
      .map((f) => (PANEL_PAGES[f] ? phrase(PANEL_PAGES[f]) : f))
      .join(", ");
  if (r.count > 1) return phrase("{count} kayıt", { count: r.count });
  if (r.table_name.startsWith("perf_") && r.changed?.length) {
    const names = r.changed.map((f) => (PERF_FIELDS[f] ? phrase(PERF_FIELDS[f]) : f)).join(", ");
    // The reason typed for a step back or a handover.
    return r.field ? `${names} · ${[r.field].flat().join(", ")}` : names;
  }
  return r.changed?.length ? phrase("{count} alan", { count: r.changed.length }) : "";
}

/** Rows of one transaction (same time, person, action and table) become one entry; order is kept. */
export function foldAudit(rows: AuditRow[]): AuditEntry[] {
  const out: AuditEntry[] = [];
  for (const r of rows) {
    const p = out.at(-1);
    if (
      p &&
      r.action !== "export" &&
      r.action !== "reveal" &&
      p.created_at === r.created_at &&
      p.actor_user_id === r.actor_user_id &&
      p.action === r.action &&
      p.table_name === r.table_name
    )
      p.count++;
    else out.push({ ...r, count: 1 });
  }
  return out;
}
