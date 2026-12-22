import { describe, expect, it, vi } from "vitest";
import { parseBulletin, refreshRates } from "./exchange-rates";

const xml = (
  date: string,
) => `<?xml version="1.0" encoding="UTF-8"?><Tarih_Date Tarih="${date}" Date="x" Bulten_No="2026/241" >
<Currency CrossOrder="0" Kod="USD" CurrencyCode="USD"><Unit>1</Unit><ForexBuying>51.3744</ForexBuying><ForexSelling>51.4670</ForexSelling></Currency>
<Currency CrossOrder="5" Kod="JPY" CurrencyCode="JPY"><Unit>100</Unit><ForexSelling>31.9025</ForexSelling></Currency>
<Currency CrossOrder="0" Kod="XDR" CurrencyCode="XDR"><Unit>1</Unit><ForexSelling/></Currency></Tarih_Date>`;

describe("exchange rates", () => {
  it("reads the selling rate for one unit", () => {
    expect(parseBulletin(xml("22.12.2026"), "2026-12-22")).toEqual({ USD: 51.467, JPY: 0.319025 });
    expect(parseBulletin(xml("21.12.2026"), "2026-12-22")).toBeNull();
    expect(parseBulletin("<html>bakım</html>", "2026-12-22")).toBeNull();
  });

  it("stores missing weekdays: today only when it is out, a past day without a file as a holiday", async () => {
    const saveRates = vi.fn(async () => undefined);
    const fetchFn = vi.fn(async (url: string) =>
      url.includes("18122026")
        ? new Response(xml("18.12.2026"))
        : new Response("yok", { status: 404 }),
    );
    // Tuesday 22 December, 01:30 in Istanbul (still Monday in UTC); Monday is stored already.
    const saved = await refreshRates(
      { rateDays: async () => ["2026-12-21"], saveRates },
      new Date("2026-12-21T22:30:00Z"),
      fetchFn as unknown as typeof fetch,
    );
    expect(fetchFn).toHaveBeenCalledTimes(10);
    expect(fetchFn.mock.calls[0]![0]).toBe("https://www.tcmb.gov.tr/kurlar/202612/22122026.xml");
    expect(saved).toBe(9);
    expect(saveRates).toHaveBeenNthCalledWith(1, "2026-12-18", { USD: 51.467, JPY: 0.319025 });
    expect(saveRates).toHaveBeenNthCalledWith(2, "2026-12-17", {});
  });

  it("does not store anything when the bank answers with an error", async () => {
    const saveRates = vi.fn(async () => undefined);
    await expect(
      refreshRates(
        { rateDays: async () => [], saveRates },
        new Date("2026-12-22T14:00:00Z"),
        (async () => new Response("hata", { status: 503 })) as unknown as typeof fetch,
      ),
    ).rejects.toThrow("tcmb 2026-12-22: 503");
    expect(saveRates).not.toHaveBeenCalled();
  });
});
