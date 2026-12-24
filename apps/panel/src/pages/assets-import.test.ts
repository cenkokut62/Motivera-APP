import { describe, expect, it } from "vitest";
import { decodeCsv, nextTag, parseAssets, textCells } from "./assets-import";

describe("textCells", () => {
  it("reads a pasted table, Excel's semicolons, commas and quoted cells", () => {
    expect(textCells("Z-1\tMasa; ahşap")).toEqual([["Z-1", "Masa; ahşap"]]);
    expect(textCells('\uFEFFZ-1;"Masa; ""L"" tipi";Mobilya\r\nZ-2;Koltuk')).toEqual([
      ["Z-1", 'Masa; "L" tipi', "Mobilya"],
      ["Z-2", "Koltuk"],
    ]);
    expect(textCells("Z-1,Masa")).toEqual([["Z-1", "Masa"]]);
    expect(textCells('Z-1;Monitör 24"')).toEqual([["Z-1", 'Monitör 24"']]);
  });
  it("reads Turkish letters of an Excel CSV", () => {
    expect(decodeCsv(new Uint8Array([0xde, 0x61, 0x72, 0x6a]).buffer)).toBe("Şarj");
    expect(decodeCsv(new TextEncoder().encode("Şarj").buffer as ArrayBuffer)).toBe("Şarj");
  });
});

describe("parseAssets", () => {
  it("skips the title and empty rows, keeps the row numbers and names each problem", () => {
    const rows = parseAssets(
      [
        ["Zimmet no *", "Ad *", "Kategori", "Seri no"],
        ["Z-1", "Masa", null, 4512],
        [null, null],
        ["z-1", "Koltuk"],
        ["Z-9", "Lamba"],
        ["", "Dolap"],
        ["Z-3", ""],
        ["Z-4", "x".repeat(151)],
      ],
      new Set(["z-9"]),
    );
    expect(rows.map((r) => [r.line, r.error?.slice(0, 16)])).toEqual([
      [2, undefined],
      [4, "Bu numara listed"],
      [5, "Bu numara firmad"],
      [6, "Zimmet numarası "],
      [7, "Ad yok"],
      [8, "En çok 150 karak"],
    ]);
    expect(rows[0]).toMatchObject({ category: "", serial_no: "4512" });
  });
});

describe("nextTag", () => {
  it("continues the most used numbering", () => {
    expect(nextTag(["ZMT-007", "ZMT-099", "A1"])).toBe("ZMT-100");
    expect(nextTag(["0009"])).toBe("0010");
    expect(nextTag(["masa"])).toBe("");
    expect(nextTag([])).toBe("");
  });
});
