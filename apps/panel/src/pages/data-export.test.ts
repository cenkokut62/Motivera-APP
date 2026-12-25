import { strFromU8 } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { type ExportData, exportCell, exportTables, zipPaths } from "./data-export";

const file = (name: string, path = "t/x.pdf") => ({
  bucket: "documents",
  path,
  folder: "personel",
  name,
});

vi.mock("../lib/supabase", () => ({ supabase: {} }));

describe("zipPaths", () => {
  it("never gives two files the same path", () => {
    expect(zipPaths([file("1 Kimlik"), file("1 Kimlik"), file("1 kimlik")])).toEqual([
      "personel/1 Kimlik.pdf",
      "personel/1 Kimlik (2).pdf",
      "personel/1 kimlik (3).pdf",
    ]);
  });
  it("cannot leave its folder", () => {
    expect(zipPaths([file("../../a/b", "t/x.PNG")])).toEqual(["personel/..-..-a-b.PNG"]);
  });
});

describe("exportCell", () => {
  it("writes Turkish values", () => {
    expect(exportCell(true)).toBe("Evet");
    expect(exportCell("2026-03-05")).toBe("05.03.2026");
    // As Postgres prints jsonb: shorter key first.
    expect(exportCell('{"to": "2026-03-09", "from": "2026-03-05"}')).toBe(
      "05.03.2026 - 09.03.2026",
    );
    expect(exportCell(4.5)).toBe("4,5");
    expect(exportCell("left", { left: "Ayrıldı" })).toBe("Ayrıldı");
    expect(exportCell("unknown", { left: "Ayrıldı" })).toBe("unknown");
    expect(exportCell(null)).toBe("");
  });
});

describe("exportTables", () => {
  const data = {
    employees: [{ employee_no: "1", first_name: "Derya", status: "active" }],
    assets: null,
    files: [],
  } as unknown as ExportData;
  it("has a sheet for flow tasks", () => {
    const out = exportTables({
      tasks: [{ title: "Kartı teslim al", status: "done" }],
      files: [],
    } as unknown as ExportData);
    expect(strFromU8(out["tablolar/akis-gorevleri.csv"] as Uint8Array)).toContain("Tamamlandı");
  });
  it("skips empty tables and columns the server left out", () => {
    const out = exportTables(data);
    expect(Object.keys(out)).toEqual(["tablolar/personel.csv"]);
    // The BOM makes Excel read the Turkish letters; the decoder drops it.
    expect([...(out["tablolar/personel.csv"] as Uint8Array).slice(0, 3)]).toEqual([
      0xef, 0xbb, 0xbf,
    ]);
    expect(strFromU8(out["tablolar/personel.csv"] as Uint8Array)).toBe(
      "Sicil;Ad;Durum\r\n1;Derya;Aktif\r\n",
    );
  });
});
