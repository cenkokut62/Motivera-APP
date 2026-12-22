/** Daily TCMB (Central Bank) bulletins: forex selling rates in TL for one unit of each currency. */
export interface RatesBackend {
  /** Bulletin days (YYYY-MM-DD) already stored since the given day. */
  rateDays(since: string): Promise<string[]>;
  saveRates(day: string, rates: Record<string, number>): Promise<void>;
}

const WINDOW_DAYS = 120;
const PER_RUN = 10;

const istanbulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });

/** The bulletin of one day; null when the file is not a bulletin of that day. */
export function parseBulletin(xml: string, day: string): Record<string, number> | null {
  const [y, m, d] = day.split("-");
  if (!new RegExp(`<Tarih_Date[^>]*\\sTarih="${d}\\.${m}\\.${y}"`).test(xml)) return null;
  const rates: Record<string, number> = {};
  for (const [, code, body] of xml.matchAll(
    /<Currency\s[^>]*CurrencyCode="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Currency>/g,
  )) {
    const unit = Number(/<Unit>\s*([\d.]+)\s*<\/Unit>/.exec(body!)?.[1]);
    const selling = Number(/<ForexSelling>\s*([\d.]+)\s*<\/ForexSelling>/.exec(body!)?.[1]);
    if (unit > 0 && selling > 0) rates[code!] = Number((selling / unit).toFixed(6));
  }
  return rates.USD ? rates : null;
}

/**
 * Stores the newest missing weekday bulletins, a few per run, so a new project fills the window in some hours.
 * A past weekday without a file is a holiday and is stored empty; today's file may simply not be out yet.
 */
export async function refreshRates(
  backend: RatesBackend,
  now = new Date(),
  fetchFn: typeof fetch = fetch,
): Promise<number> {
  const today = istanbulDay.format(now);
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) =>
    new Date(Date.parse(today) - i * 86_400_000).toISOString().slice(0, 10),
  ).filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
  const known = new Set(await backend.rateDays(days.at(-1)!));
  let saved = 0;
  for (const day of days.filter((d) => !known.has(d)).slice(0, PER_RUN)) {
    const [y, m, d] = day.split("-");
    const res = await fetchFn(`https://www.tcmb.gov.tr/kurlar/${y}${m}/${d}${m}${y}.xml`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      if (day === today) continue;
      await backend.saveRates(day, {});
    } else {
      const rates = res.ok ? parseBulletin(await res.text(), day) : null;
      if (!rates) throw new Error(`tcmb ${day}: ${res.status}`);
      await backend.saveRates(day, rates);
    }
    saved++;
  }
  return saved;
}
