/** Ready-made views of the HQ firm list and its filters in the page address. */

export interface TenantListRow {
  status: string;
  trialEndsAt: string | null;
  subscription: string | null;
  setupDone: number;
  setupTotal: number;
}

const WEEK = 7 * 86_400_000;

/** Keys are the ?gorunum= values. */
export const TENANT_VIEWS: Record<
  string,
  { label: string; match: (t: TenantListRow, now: number) => boolean }
> = {
  tumu: { label: "Tümü", match: () => true },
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
