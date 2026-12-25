import { PROVINCES, fold } from "@motivera/shared";

/** The lists the personnel card picks from: addresses (TurkiyeAPI: TÜİK and PTT data) and universities (YÖK). */
export type ReferenceSource = "address" | "university";
/** [list, parent, name, detail] of public.reference_items. */
export type ReferenceItem = [string, string, string, string | null];

export interface ReferenceBackend {
  /** Sources to read now, with the version stored last (reference_due). */
  dueLists(): Promise<{ source: ReferenceSource; version: string | null }[]>;
  /** null items: nothing new at the source. The database refuses a list that shrank (save_reference). */
  saveList(source: ReferenceSource, items: ReferenceItem[] | null, version: string): Promise<void>;
  listFailed(source: ReferenceSource, code: string): Promise<void>;
}

const ADDRESS = "https://api.turkiyeapi.dev/v2";
/** YÖK's list by kind: state, foundation, foundation vocational schools, Northern Cyprus. */
const YOK = [1, 2, 3, 6].map((t) => `https://www.yok.gov.tr/university?type=${t}`);

/** A code HQ shows; never the text of the page. */
class ListError extends Error {}

async function read(url: string, fetchFn: typeof fetch) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new ListError(`http_${res.status}`);
  return res;
}

interface Place {
  id: number;
  name: string;
  provinceId?: number;
  districtId?: number;
  postalCode?: string | null;
}

/** The product writes some provinces with a circumflex (Hakkâri); cards must match that spelling. */
const provinceName = (name: string) => PROVINCES.find((p) => fold(p) === fold(name)) ?? name;

export function addressItems(
  provinces: Place[],
  districts: Place[],
  neighborhoods: Place[],
): ReferenceItem[] {
  if (provinces.length < 81 || districts.length < 900 || neighborhoods.length < 40_000)
    throw new ListError("incomplete");
  const province = new Map(provinces.map((p) => [p.id, provinceName(p.name.trim())]));
  const district = new Map<number, { parent: string; name: string }>();
  for (const d of districts) {
    const parent = province.get(d.provinceId!);
    if (!parent) throw new ListError("orphan");
    district.set(d.id, { parent, name: d.name.trim() });
  }
  // A district may have the same name twice (two towns in it): one row, without a postal code that would be a guess.
  const places = new Map<string, ReferenceItem>();
  for (const n of neighborhoods) {
    const d = district.get(n.districtId!);
    if (!d) throw new ListError("orphan");
    const parent = `${d.parent}/${d.name}`;
    const name = n.name.trim();
    const key = `${parent}/${name}`;
    const code = n.postalCode ?? null;
    const known = places.get(key);
    places.set(key, ["neighborhood", parent, name, known && known[3] !== code ? null : code]);
  }
  return [
    ...[...province.values()].map((name): ReferenceItem => ["province", "", name, null]),
    ...[...district.values()].map((d): ReferenceItem => ["district", d.parent, d.name, null]),
    ...places.values(),
  ];
}

const ACRONYMS = new Set(["KTO", "MEF", "TED", "TOBB"]);

/** "İSTANBUL SAĞLIK VE TEKNOLOJİ ÜNİVERSİTESİ" as people write it. */
export const titleCase = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\p{L}\p{M}]+/gu, (w) => {
      if (ACRONYMS.has(w)) return w;
      const low = w.toLocaleLowerCase("tr-TR");
      return low === "ve" || low === "i"
        ? low
        : low.charAt(0).toLocaleUpperCase("tr-TR") + low.slice(1);
    });

const unescapeHtml = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

export function universityItems(pages: string[]): ReferenceItem[] {
  const items = new Map<string, ReferenceItem>();
  for (const page of pages)
    for (const [, name, city] of page.matchAll(
      /university-card-uni"\s+data-name="([^"]+)"\s+data-city="([^"]*)"/g,
    )) {
      const label = titleCase(unescapeHtml(name!));
      const place = titleCase(unescapeHtml(city!));
      items.set(label, ["university", "", label, place ? provinceName(place) : null]);
    }
  if (items.size < 150) throw new ListError("incomplete");
  return [...items.values()];
}

async function load(
  source: ReferenceSource,
  version: string | null,
  now: Date,
  fetchFn: typeof fetch,
): Promise<{ items: ReferenceItem[] | null; version: string }> {
  if (source === "university") {
    const pages = await Promise.all(YOK.map(async (u) => (await read(u, fetchFn)).text()));
    return { items: universityItems(pages), version: now.toISOString().slice(0, 10) };
  }
  // The files are 12 MB: ask first whether they changed.
  const meta = (await (await read(`${ADDRESS}/meta`, fetchFn)).json()) as {
    data: { datasetVersion: string; lastUpdated: string };
  };
  const next = `${meta.data.datasetVersion} ${meta.data.lastUpdated}`;
  if (next === version) return { items: null, version: next };
  const file = async (name: string) =>
    (await (await read(`${ADDRESS}/datasets/${name}.json`, fetchFn)).json()) as Place[];
  const [provinces, districts, neighborhoods, villages] = await Promise.all(
    ["provinces", "districts", "neighborhoods", "villages"].map(file),
  );
  return {
    items: addressItems(provinces!, districts!, [...neighborhoods!, ...villages!]),
    version: next,
  };
}

/** Reads the given sources (default: the due ones). One failure does not stop the other. */
export async function refreshLists(
  backend: ReferenceBackend,
  sources?: ReferenceSource[],
  now = new Date(),
  fetchFn: typeof fetch = fetch,
): Promise<{ updated: number; failed: number }> {
  const due = sources?.map((source) => ({ source, version: null })) ?? (await backend.dueLists());
  const result = { updated: 0, failed: 0 };
  for (const { source, version } of due) {
    try {
      const list = await load(source, version, now, fetchFn);
      await backend.saveList(source, list.items, list.version);
      result.updated++;
    } catch (err) {
      result.failed++;
      const message = (err as Error).message;
      console.error("reference lists: update failed", source, message);
      const code =
        err instanceof ListError
          ? message
          : message === "list too short"
            ? "too_short"
            : message.startsWith("db_")
              ? "not_saved"
              : "unreachable";
      await backend.listFailed(source, code).catch(() => undefined);
    }
  }
  return result;
}
