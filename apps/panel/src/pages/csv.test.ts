import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@motivera/ui/csv";

describe("csv", () => {
  it("quotes separators, quotes and line breaks", () => {
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
  it("neutralises formulas", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-1+2")).toBe("'-1+2");
    expect(csvCell("@x")).toBe("'@x");
  });
  it("renders empty values and a BOM header", () => {
    expect(csvCell(null)).toBe("");
    expect(toCsv(["a", "b"], [[1, null]])).toBe("\uFEFFa;b\r\n1;\r\n");
  });
});
