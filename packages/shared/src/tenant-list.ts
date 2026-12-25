/** Ready-made views of the HQ firm list and its filters in the page address. */

export interface TenantListRow {
  status: string;
  trialEndsAt: string | null;
  subscription: string | null;
  setupDone: number;
  setupTotal: number;
  health: string | null;
}

type HealthTone = "success" | "warning" | "danger";
/** private.tenant_health decides the level and the reasons; the texts are here. */
export const HEALTH_LEVEL: Record<string, { label: string; tone: HealthTone }> = {
  good: { label: "İyi", tone: "success" },
  watch: { label: "Dikkat", tone: "warning" },
  risk: { label: "Riskli", tone: "danger" },
};
export const HEALTH_REASONS: Record<
  string,
  { level: "risk" | "watch"; label: string; detail: string }
> = {
  locked: {
    level: "risk",
    label: "Hesap kilitli",
    detail: "Çalışanlar giremiyor, yalnızca firma sahibi ödeme için girebilir.",
  },
  past_due: {
    level: "risk",
    label: "Ödeme alınamadı",
    detail: "Kart ya da ödeme yöntemi reddedildi.",
  },
  canceling: {
    level: "risk",
    label: "Abonelik iptal edildi",
    detail: "Dönem sonunda sona erecek.",
  },
  idle_14: {
    level: "risk",
    label: "14 gündür kullanılmıyor",
    detail: "Bu sürede kimse girmedi ve işlem yapmadı.",
  },
  idle_7: {
    level: "watch",
    label: "7 gündür kullanılmıyor",
    detail: "14 gün olursa riskli sayılır.",
  },
  trial_ending: {
    level: "watch",
    label: "Deneme bitiyor",
    detail: "7 günden az kaldı, sonra hesap kilitlenir.",
  },
  setup_open: {
    level: "watch",
    label: "Kurulum yarım",
    detail: "Kayıttan bu yana 7 günden fazla geçti.",
  },
  flows_stuck: {
    level: "watch",
    label: "Takılan akış var",
    detail: "Ayrıntısı Kullanım bölümünde.",
  },
  quota_over: {
    level: "watch",
    label: "Paket sınırı aşıldı",
    detail: "Ayrıntısı Kullanım bölümünde. Hiçbir şey engellenmez.",
  },
  messages_stuck: {
    level: "watch",
    label: "Gönderilemeyen bildirim var",
    detail: "Ayrıntısı Kullanım bölümünde.",
  },
};

const WEEK = 7 * 86_400_000;

/** Keys are the ?gorunum= values. */
export const TENANT_VIEWS: Record<
  string,
  { label: string; match: (t: TenantListRow, now: number) => boolean }
> = {
  tumu: { label: "Tümü", match: () => true },
  riskli: { label: "Riskli", match: (t) => t.health === "risk" },
  "deneme-bitiyor": {
    label: "Denemesi bitiyor",
    match: (t, now) =>
      t.status === "trial" &&
      t.trialEndsAt !== null &&
      new Date(t.trialEndsAt).getTime() < now + WEEK,
  },
  "odeme-alinamadi": {
    label: "Ödemesi alınamadı",
    match: (t) => t.subscription === "past_due" && t.status !== "anonymized",
  },
  "kurulum-yarim": {
    label: "Kurulumu yarım",
    match: (t) => (t.status === "trial" || t.status === "active") && t.setupDone < t.setupTotal,
  },
  kilitli: { label: "Kilitli", match: (t) => t.status === "locked" },
  anonimlestirme: {
    label: "Anonimleştirme bekliyor",
    match: (t) => t.status === "anonymization_ready",
  },
};

export interface ListFilters {
  query: string;
  columns: { id: string; value: unknown }[];
}
/** Address parameter -> table column; a range is kept as "from..to". */
export type FilterParams = Record<string, { column: string; range?: boolean }>;

export function readListFilters(params: URLSearchParams, map: FilterParams): ListFilters {
  const columns = Object.entries(map).flatMap(([key, { column, range }]) => {
    const raw = params.get(key);
    if (!raw) return [];
    const value = range ? raw.split("..", 2) : raw.split(",").filter(Boolean);
    if (range && value.length === 1) value.push("");
    return value.some(Boolean) ? [{ id: column, value }] : [];
  });
  return { query: params.get("ara") ?? "", columns };
}

export function writeListFilters(filters: ListFilters, map: FilterParams): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("ara", filters.query.trim());
  for (const [key, { column, range }] of Object.entries(map)) {
    const value = filters.columns.find((c) => c.id === column)?.value;
    if (Array.isArray(value) && value.some(Boolean))
      params.set(key, value.join(range ? ".." : ","));
  }
  return params;
}
