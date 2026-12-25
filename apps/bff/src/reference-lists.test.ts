import { describe, expect, it, vi } from "vitest";
import {
  type ReferenceBackend,
  addressItems,
  refreshLists,
  titleCase,
  universityItems,
} from "./reference-lists";

const provinces = Array.from({ length: 81 }, (_, i) => ({ id: i + 1, name: `İl ${i + 1}` }));
provinces[29] = { id: 30, name: "Hakkari" };
const districts = Array.from({ length: 900 }, (_, i) => ({
  id: 1000 + i,
  name: `İlçe ${i}`,
  provinceId: i === 0 ? 30 : 1,
}));
const neighborhoods = Array.from({ length: 40_000 }, (_, i) => ({
  id: i,
  name: `Mahalle ${i}`,
  districtId: 1000 + (i % 900),
  postalCode: "01000",
}));
const card = (name: string, city: string) =>
  `<div class="university-card-uni" data-name="${name}" data-city="${city}">`;
const page = (n: number) =>
  Array.from({ length: n }, (_, i) => card(`DENEME ${i} ÜNİVERSİTESİ`, "İZMİR")).join("");

function setup(due: Awaited<ReturnType<ReferenceBackend["dueLists"]>>) {
  const backend = {
    dueLists: vi.fn(async () => due),
    saveList: vi.fn<ReferenceBackend["saveList"]>(async () => undefined),
    listFailed: vi.fn(async () => undefined),
  };
  return backend;
}

describe("reference lists", () => {
  it("writes the university names as people do", () => {
    expect(titleCase("İSTANBUL SAĞLIK VE TEKNOLOJİ ÜNİVERSİTESİ")).toBe(
      "İstanbul Sağlık ve Teknoloji Üniversitesi",
    );
    expect(titleCase("BEZM-İ ÂLEM VAKIF ÜNİVERSİTESİ")).toBe("Bezm-i Âlem Vakıf Üniversitesi");
    expect(titleCase("TOBB EKONOMİ VE TEKNOLOJİ ÜNİVERSİTESİ")).toBe(
      "TOBB Ekonomi ve Teknoloji Üniversitesi",
    );
    expect(titleCase("IŞIK  ÜNİVERSİTESİ")).toBe("Işık Üniversitesi");
  });

  it("reads YÖK's cards and refuses a page that lost them", () => {
    const items = universityItems([page(150), card("K&#304;L&#304;S &amp; B", "HAKKARİ")]);
    expect(items).toHaveLength(151);
    expect(items[0]).toEqual(["university", "", "Deneme 0 Üniversitesi", "İzmir"]);
    expect(items[150]).toEqual(["university", "", "Kilis & B", "Hakkâri"]);
    expect(() => universityItems(["<html>bakım</html>"])).toThrow("incomplete");
  });

  it("links neighbourhoods by name and drops a postal code that would be a guess", () => {
    const items = addressItems(provinces, districts, [
      ...neighborhoods,
      { id: 1, name: "Mahalle 0", districtId: 1000, postalCode: "30999" },
    ]);
    expect(items).toContainEqual(["province", "", "Hakkâri", null]);
    expect(items).toContainEqual(["district", "Hakkâri", "İlçe 0", null]);
    expect(items).toContainEqual(["neighborhood", "Hakkâri/İlçe 0", "Mahalle 0", null]);
    expect(items).toContainEqual(["neighborhood", "İl 1/İlçe 1", "Mahalle 1", "01000"]);
    expect(items).toHaveLength(81 + 900 + 40_000);
    expect(() =>
      addressItems(provinces, districts, [
        ...neighborhoods,
        { id: 2, name: "X", districtId: 5, postalCode: null },
      ]),
    ).toThrow("orphan");
  });

  it("does not download the addresses again when the version is the same", async () => {
    const backend = setup([{ source: "address", version: "2025 2026-05-21" }]);
    const fetchFn = vi.fn(async () =>
      Response.json({ data: { datasetVersion: "2025", lastUpdated: "2026-05-21" } }),
    );
    expect(
      await refreshLists(backend, undefined, new Date(), fetchFn as unknown as typeof fetch),
    ).toEqual({ updated: 1, failed: 0 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(backend.saveList).toHaveBeenCalledWith("address", null, "2025 2026-05-21");
  });

  it("notes a failed source by a code and still reads the other", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const backend = setup([
      { source: "address", version: null },
      { source: "university", version: null },
    ]);
    const fetchFn = async (url: string) =>
      url.includes("yok.gov.tr")
        ? new Response(page(160))
        : new Response("kapalı", { status: 503 });
    const run = () =>
      refreshLists(
        backend,
        undefined,
        new Date("2026-12-25T10:00:00Z"),
        fetchFn as unknown as typeof fetch,
      );
    expect(await run()).toEqual({ updated: 1, failed: 1 });
    expect(backend.listFailed).toHaveBeenCalledWith("address", "http_503");
    expect(backend.saveList.mock.calls[0]![2]).toBe("2026-12-25");

    backend.saveList.mockRejectedValue(new Error("list too short"));
    await run();
    expect(backend.listFailed).toHaveBeenCalledWith("university", "too_short");

    backend.saveList.mockRejectedValue(new Error("db_57014"));
    await run();
    expect(backend.listFailed).toHaveBeenCalledWith("university", "not_saved");
  });
});
