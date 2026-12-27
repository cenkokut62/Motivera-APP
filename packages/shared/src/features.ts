import type { PermissionKey } from "./permissions";

/**
 * What a package can contain (doc §15). A module is what HQ picks; its features can be switched off one by one.
 * Keys are stored in public.plans.features; the database refuses unknown keys and closes what a package lacks
 * (private.tenant_has_feature). sync.test.ts keeps both lists equal.
 */
export const FEATURES = {
  hr_documents: {
    label: "Personel belgeleri",
    description: "Sözleşme, diploma ve diğer belgeler kartta saklanır, süresi dolanlar görünür",
  },
  hr_checklists: {
    label: "İşe giriş ve çıkış listeleri",
    description: "Görevler kişilere dağıtılır, gecikenler hatırlatılır",
  },
  hr_payroll: {
    label: "Ücret ve banka bilgileri",
    description: "Maaş geçmişi, IBAN ve TCKN şifreli ve maskeli tutulur",
  },
  hr_fields: {
    label: "Firmaya özel alanlar",
    description: "Personel kartına kendi alanlarınızı ekleyin",
  },
  hr_discipline: {
    label: "Disiplin kayıtları",
    description: "Uyarı ve kınamalar şifreli tutulur, her açılış kaydedilir",
  },
  hr_special: {
    label: "Özel nitelikli veriler",
    description: "Sağlık ve engellilik bilgileri, çalışanın açık rızasıyla",
  },
  flows: {
    label: "Talep ve onay akışları",
    description: "Form ve onay adımlarını kendiniz tasarlayın, yönetmelik değerlerine bağlayın",
  },
  leave: {
    label: "İzin yönetimi",
    description: "Yıllık, mazeret ve ücretsiz izin; bakiye, takvim ve resmî tatiller",
    needs: ["flows"],
  },
  advance: {
    label: "Avans talepleri",
    description: "Tutar ve şartlar yönetmeliğinize göre kendiliğinden kontrol edilir",
    needs: ["flows"],
  },
  expense: {
    label: "Masraf talepleri",
    description: "Fişli, dövizli masraf satırları ve bölüm bütçesi",
    needs: ["flows"],
  },
  announcements: {
    label: "Duyuru ve anket",
    description: "Hedef kitleye zamanlı duyuru, okundu raporu, kutlamalar",
  },
  chat: {
    label: "Ekip içi sohbet",
    description: "Panel kullanıcıları arasında birebir ve grup konuşması",
  },
  documents: {
    label: "Evrak kütüphanesi",
    description: "Sürümlü firma evrakı, okuma onayı ve hatırlatma",
  },
  assets: {
    label: "Zimmet takibi",
    description: "Etiketli demirbaş, teslim onayı ve tutanak",
  },
  reports: {
    label: "Raporlar",
    description: "Hazır tablolar, CSV indirme, kayıtlı ve zamanlanmış rapor",
  },
  training: {
    label: "Eğitim ve sertifika",
    description: "Kim hangi eğitimi aldı, süresi ne zaman doluyor; dolmadan hatırlatılır",
  },
  survey: {
    label: "Çalışan anketi",
    description: "İsimsiz tavsiye anketi (eNPS): puan ve yorum, sonuçlar en az beş yanıtla açılır",
  },
  performance: {
    label: "Performans",
    description:
      "Dönem hedefleri, öz, yönetici ve 360 değerlendirme, ağırlıklı puan ve kalibrasyon",
  },
  api: {
    label: "Firma API",
    description: "Kendi programlarınız personel, bölüm ve izin bilgisini anahtarla okur",
  },
} as const satisfies Record<string, { label: string; description: string; needs?: string[] }>;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as [FeatureKey, ...FeatureKey[]];

/** Modules in the order HQ and the price cards show them. */
export const PACKAGE_MODULES: { key: string; label: string; features: FeatureKey[] }[] = [
  {
    key: "hr",
    label: "İnsan kaynakları",
    features: [
      "hr_documents",
      "hr_checklists",
      "hr_payroll",
      "hr_fields",
      "hr_discipline",
      "hr_special",
      "training",
      "survey",
      "performance",
      "api",
    ],
  },
  { key: "flows", label: "Talep ve onay", features: ["flows"] },
  { key: "leave", label: "İzin", features: ["leave"] },
  { key: "finance", label: "Avans ve masraf", features: ["advance", "expense"] },
  { key: "communication", label: "İletişim", features: ["announcements", "chat"] },
  { key: "documents", label: "Evrak", features: ["documents"] },
  { key: "assets", label: "Zimmet", features: ["assets"] },
  { key: "reports", label: "Raporlar", features: ["reports"] },
];

/** In every package: sign-in and billing stand on the personnel card, so these cannot be left out. */
export const CORE_FEATURES = [
  "Personel kartları ve Excel ile aktarma",
  "Organizasyon ve org şeması",
  "Roller ve ayrıntılı yetkiler",
  "KVKK metinleri ve denetim kayıtları",
  "Motivera desteği",
];

export const featureNeeds = (key: FeatureKey): readonly FeatureKey[] =>
  (FEATURES[key] as { needs?: readonly FeatureKey[] }).needs ?? [];

/** Adds what the chosen features stand on, and puts them in registry order. */
export function withNeeds(features: Iterable<FeatureKey>): FeatureKey[] {
  const all = new Set(features);
  for (const f of all) for (const n of featureNeeds(f)) all.add(n); // a Set visits what is added on the way
  return FEATURE_KEYS.filter((f) => all.has(f));
}

/** Removes features and everything that stands on them. */
export function withoutFeatures(
  features: Iterable<FeatureKey>,
  removed: FeatureKey[],
): FeatureKey[] {
  const left = new Set(features);
  for (const f of removed) left.delete(f);
  for (const f of left) if (featureNeeds(f).some((n) => !left.has(n))) left.delete(f);
  return FEATURE_KEYS.filter((f) => left.has(f));
}

/** The feature a permission belongs to; undefined for what every package has. Same rule in private.permission_feature. */
export function permissionFeature(key: PermissionKey): FeatureKey | undefined {
  if (key.startsWith("employees.documents.")) return "hr_documents";
  if (key.startsWith("employees.payroll.")) return "hr_payroll";
  if (key.startsWith("employees.special.")) return "hr_special";
  if (key.startsWith("employees.discipline.")) return "hr_discipline";
  if (key.startsWith("employees.leave.")) return "leave";
  if (key.startsWith("advances.")) return "advance";
  if (key.startsWith("employees.training.")) return "training";
  if (key.startsWith("surveys.")) return "survey";
  if (key.startsWith("performance.")) return "performance";
  if (key.startsWith("api.")) return "api";
  if (key.startsWith("chat.")) return "chat";
  if (key.startsWith("flows.") || key.startsWith("policies.")) return "flows";
  const single: Partial<Record<PermissionKey, FeatureKey>> = {
    "employees.fields.manage": "hr_fields",
    "checklists.manage": "hr_checklists",
    "calendars.manage": "leave",
    "announcements.manage": "announcements",
    "documents.manage": "documents",
    "assets.manage": "assets",
  };
  return single[key];
}

/** The feature of a flow or policy template (same rule in private.template_feature). */
export function templateFeature(policyTemplateKey: string | null): FeatureKey {
  if (policyTemplateKey === "advance" || policyTemplateKey === "expense") return policyTemplateKey;
  return policyTemplateKey?.endsWith("_leave") ? "leave" : "flows";
}

/** Panel pages that come with a feature: path under /:slug, menu label. HQ shows them while editing a package. */
export const FEATURE_PAGES = {
  talepler: { label: "Taleplerim", feature: "flows" },
  onaylar: { label: "Onay kutusu", feature: "flows" },
  sohbet: { label: "Sohbet", feature: "chat" },
  duyurular: { label: "Duyurular", feature: "announcements" },
  surecler: { label: "Süreçler", feature: "hr_checklists" },
  evrak: { label: "Evrak", feature: "documents" },
  zimmet: { label: "Zimmet", feature: "assets" },
  avanslar: { label: "Avanslar", feature: "advance" },
  disiplin: { label: "Disiplin", feature: "hr_discipline" },
  "izin-takvimi": { label: "İzin takvimi", feature: "leave" },
  raporlar: { label: "Raporlar", feature: "reports" },
  yonetmelikler: { label: "Yönetmelikler", feature: "flows" },
  akislar: { label: "Akışlar", feature: "flows" },
  takvim: { label: "Çalışma takvimi", feature: "leave" },
  egitimler: { label: "Eğitimler", feature: "training" },
  anketler: { label: "Anketler", feature: "survey" },
  performans: { label: "Performans", feature: "performance" },
} as const satisfies Record<string, { label: string; feature: FeatureKey }>;

export const pageFeature = (page: string): FeatureKey | undefined =>
  (FEATURE_PAGES as Record<string, { feature: FeatureKey }>)[page]?.feature;

/** A library template is offered unless hidden, and only to the sectors it names (none named: everyone). */
export const offeredTemplate = (
  t: { hidden: boolean; sectors: string[] | null },
  sector: string | null | undefined,
) => !t.hidden && (!t.sectors || Boolean(sector && t.sectors.includes(sector)));
