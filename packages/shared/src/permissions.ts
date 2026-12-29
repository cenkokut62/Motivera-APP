// Permission keys: <module>.<action> (English, decision doc §5). Labels are what the UI shows.
// The DB catalog (public.permissions) is seeded from this list; sync.test.ts keeps both equal.
export const PERMISSIONS = {
  "panel.access": { module: "panel", label: "Firma paneline giriş" },
  "roles.view": { module: "roles", label: "Rolleri görüntüle" },
  "roles.create": { module: "roles", label: "Rol oluştur" },
  "roles.edit": { module: "roles", label: "Rol düzenle" },
  "roles.delete": { module: "roles", label: "Rol sil" },
  "members.view": { module: "members", label: "Yetkilileri görüntüle" },
  "members.invite": { module: "members", label: "Yetkili davet et" },
  "members.edit": { module: "members", label: "Yetkiliye rol ata veya rolünü kaldır" },
  "members.remove": { module: "members", label: "Yetkiliyi firmadan çıkar" },
  "settings.edit": { module: "settings", label: "Firma ayarlarını düzenle" },
  "audit.view": { module: "audit", label: "Denetim kaydını görüntüle" },
  "org.edit": {
    module: "org",
    label:
      "Organizasyon yapısını düzenle (departman, ekip, lokasyon, pozisyon, maaş bandı, masraf merkezi, bölüm bütçesi)",
  },
  "employees.view": { module: "employees", label: "Personel kartlarını görüntüle" },
  "employees.create": { module: "employees", label: "Personel ekle" },
  "employees.edit": {
    module: "employees",
    label: "Personel kartını düzenle (pozisyon, istihdam, avatar)",
  },
  "employees.offboard": {
    module: "employees",
    label: "İşten ayır, ayrılışı geri al",
  },
  "employees.personal.view": {
    module: "employees",
    label: "Kişisel ve iletişim bilgilerini görüntüle",
  },
  "employees.personal.edit": {
    module: "employees",
    label: "Kişisel ve iletişim bilgilerini düzenle",
  },
  "employees.payroll.view": {
    module: "employees",
    label: "Ücret ve banka bilgilerini maskeli görüntüle (TCKN, IBAN, maaş)",
  },
  "employees.payroll.reveal": {
    module: "employees",
    label: "Ücret ve banka bilgilerinin açık değerini görüntüle (her açma kaydedilir)",
  },
  "employees.payroll.edit": {
    module: "employees",
    label: "Ücret ve banka bilgilerini düzenle",
  },
  "employees.special.view": {
    module: "employees",
    label: "Özel nitelikli verileri görüntüle (sağlık, engellilik, kan grubu; her açma kaydedilir)",
  },
  "employees.special.edit": {
    module: "employees",
    label: "Özel nitelikli verileri ve kâğıt rızayı düzenle",
  },
  "employees.discipline.view": {
    module: "employees",
    label: "Disiplin kayıtlarını görüntüle (açıklamanın her açılışı kaydedilir)",
  },
  "employees.discipline.edit": {
    module: "employees",
    label: "Disiplin kayıtlarını ekle, düzenle ve sil",
  },
  "employees.documents.view": { module: "employees", label: "Personel belgelerini görüntüle" },
  "employees.documents.edit": { module: "employees", label: "Personel belgesi yükle ve sil" },
  "employees.leave.view": {
    module: "employees",
    label: "İzin bakiyesini ve devamsızlık kayıtlarını görüntüle",
  },
  "employees.leave.edit": {
    module: "employees",
    label: "İzin bakiyesini düzelt, devamsızlık ekle ve sil",
  },
  "employees.training.view": {
    module: "employees",
    label: "Eğitim ve sertifika kayıtlarını görüntüle",
  },
  "employees.training.edit": { module: "employees", label: "Eğitim ekle ve kayıtları düzenle" },
  "surveys.manage": { module: "surveys", label: "Çalışan anketi aç, kapat ve sonuçlarını gör" },
  "performance.manage": {
    module: "performance",
    label: "Performans dönemi aç, yürüt ve bütün değerlendirmeleri gör",
  },
  "api.manage": { module: "api", label: "API anahtarı oluştur ve iptal et" },
  "announcements.manage": {
    module: "announcements",
    label: "Duyuruları yönet ve okundu raporunu gör",
  },
  "documents.manage": {
    module: "documents",
    label: "Evrak kütüphanesini yönet ve onay raporunu gör",
  },
  "checklists.manage": {
    module: "checklists",
    label: "İşe giriş ve işten çıkış listelerini hazırla, başlat ve izle",
  },
  "assets.manage": { module: "assets", label: "Zimmet kalemlerini yönet, zimmet ver ve iade al" },
  "employees.fields.manage": {
    module: "employees",
    label: "Personel kartı alanlarını yönet (firmaya özel alanlar)",
  },
  "flows.view": { module: "flows", label: "Akışları ve çalışma geçmişini görüntüle" },
  "flows.manage": { module: "flows", label: "Akış oluştur, düzenle ve yayınla" },
  "policies.view": { module: "policies", label: "Yönetmelikleri ve parametrelerini görüntüle" },
  "policies.manage": {
    module: "policies",
    label: "Yönetmelik ve parametreleri düzenle ve yayınla",
  },
  "advances.view": { module: "advances", label: "Avans kayıtlarını ve kesintileri görüntüle" },
  "advances.manage": {
    module: "advances",
    label:
      "Avansı ödendi işaretle; kesintileri onayla, ertele, kapat ve iptal et; devreden avans ekle",
  },
  "calendars.manage": {
    module: "calendars",
    label: "Çalışma takvimlerini ve firma tatillerini düzenle",
  },
  "chat.groups": { module: "chat", label: "Sohbette grup kur" },
} as const satisfies Record<string, { module: string; label: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const MODULE_LABELS: Record<string, string> = {
  panel: "Panel",
  roles: "Roller",
  members: "Yetkililer",
  settings: "Firma ayarları",
  audit: "Denetim kaydı",
  org: "Organizasyon",
  employees: "Personel",
  checklists: "Süreçler",
  surveys: "Anket",
  api: "Firma API",
  performance: "Performans",
  announcements: "Duyurular",
  documents: "Evrak",
  assets: "Zimmet",
  advances: "Avans",
  flows: "Akışlar",
  policies: "Yönetmelikler",
  calendars: "Çalışma takvimleri",
  chat: "Sohbet",
};

// HQ permission keys (Motivera team, doc §18). Seeded into public.hq_permissions; sync.test.ts keeps both equal.
export const HQ_PERMISSIONS = {
  "hq.staff.view": { module: "staff", label: "HQ ekibini görüntüle" },
  "hq.staff.manage": { module: "staff", label: "HQ ekibine kişi ekle, rol ata, çıkar" },
  "hq.roles.manage": { module: "roles", label: "HQ rollerini yönet" },
  "hq.tenants.view": { module: "tenants", label: "Firmaları görüntüle" },
  "hq.tenants.manage": {
    module: "tenants",
    label: "Firma durumunu değiştir (deneme uzatma, aktifleştirme, kilit)",
  },
  "hq.billing.manage": {
    module: "tenants",
    label: "Firmanın aboneliğini yönet (havale ödemesi, bitiş tarihi, ek modül, indirim kuponu)",
  },
  "hq.bank.manage": {
    module: "tenants",
    label: "Havale alınan banka hesaplarını yönet (IBAN ekleme, değiştirme)",
  },
  "hq.accounting.export": { module: "tenants", label: "Muhasebe dökümü indir" },
  "hq.bank.approve": { module: "tenants", label: "IBAN ekleme ve değişikliğini onayla" },
  "hq.bank.statements": { module: "tenants", label: "Banka ekstresi yükle ve eşleştir" },
  "hq.refunds.open": { module: "tenants", label: "Havale iadesi kaydı aç" },
  "hq.refunds.approve": {
    module: "tenants",
    label: "Havale iadesini onayla ve gönderildi olarak işaretle",
  },
  "hq.tenants.care": {
    module: "tenants",
    label: "Firma takibini yönet (sorumlu, etiket, ekip içi not, görev)",
  },
  "hq.tenants.mail": { module: "tenants", label: "Firma sahibine e-posta gönder" },
  "hq.tenants.access": {
    module: "tenants",
    label: "Firmanın paneline gir (firma destek erişimini açtıysa, gerekçeyle, kayıt altında)",
  },
  "hq.tenants.transfer": {
    module: "tenants",
    label:
      "Firma sahipliğini devret, telefonunu kaybedenin iki adımlı doğrulamasını sıfırla (gerekçeyle)",
  },
  "hq.plans.manage": {
    module: "plans",
    label: "Paketleri, fiyatları ve indirim kuponlarını yönet",
  },
  "hq.email_templates.edit": { module: "email_templates", label: "E-posta şablonlarını düzenle" },
  "hq.mobile.manage": {
    module: "mobile",
    label: "Mobil uygulamanın desteklenen sürümlerini yönet (zorunlu güncelleme)",
  },
  "hq.support.view": { module: "support", label: "Destek kayıtlarını görüntüle" },
  "hq.support.manage": {
    module: "support",
    label: "Destek kayıtlarını yanıtla ve ata (yeni kayıtlar bu yetkideki kişilere dağıtılır)",
  },
  "hq.automations.manage": {
    module: "automations",
    label: "Otomasyonları yönet (yeni firmalara sorumlu atama)",
  },
  "hq.announcements.manage": {
    module: "announcements",
    label: "Firmalara panel duyurusu yaz ve yayınla",
  },
  "hq.holidays.manage": { module: "calendar", label: "Resmi tatil günlerini yönet" },
  "hq.templates.manage": {
    module: "templates",
    label: "Hazır şablonları ve sektör önerilerini yönet",
  },
  "hq.security.manage": { module: "security", label: "Güvenlik olaylarını ve engelleri yönet" },
  "hq.system.view": { module: "system", label: "Sistem izlemeyi görüntüle" },
  "hq.system.manage": {
    module: "system",
    label: "Zamanlanmış işleri çalıştır, durdur ve uyarıları kapat",
  },
} as const satisfies Record<string, { module: string; label: string }>;

export type HqPermissionKey = keyof typeof HQ_PERMISSIONS;

export const HQ_MODULE_LABELS: Record<string, string> = {
  staff: "HQ ekibi",
  roles: "HQ rolleri",
  tenants: "Firmalar",
  plans: "Paketler",
  email_templates: "E-posta şablonları",
  mobile: "Mobil uygulama",
  support: "Destek",
  automations: "Otomasyon",
  announcements: "Firma duyuruları",
  system: "Sistem",
  security: "Güvenlik",
  calendar: "Resmi tatiller",
  templates: "Hazır şablonlar",
};
