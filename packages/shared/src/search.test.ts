import { describe, expect, it } from "vitest";
import { fold, searchItems } from "./search";

const items = [
  { key: "p", group: "Sayfalar", label: "Personel" },
  { key: "1", group: "Personel", label: "Can Işık", detail: "Satış uzmanı", keywords: "S-014" },
  { key: "2", group: "Personel", label: "Işıl Çetin", detail: "İK uzmanı" },
  { key: "3", group: "Personel", label: "Ayşe Demir" },
];
const keys = (q: string, n?: number) => searchItems(items, q, n).map((i) => i.key);

describe("search", () => {
  it("ignores Turkish letters and case", () => {
    expect(fold("İIıi ŞĞÜÖÇ")).toBe("iiii sguoc");
    expect(keys("AYSE")).toEqual(["3"]);
    expect(keys("isik")).toEqual(["1"]);
  });
  it("needs every word, in any field and order", () => {
    expect(keys("uzmanı can")).toEqual(["1"]);
    expect(keys("s-014")).toEqual(["1"]);
    expect(keys("can demir")).toEqual([]);
  });
  it("puts labels that start with the query first and limits each group", () => {
    expect(keys("ış")).toEqual(["2", "1"]);
    expect(keys("ış", 1)).toEqual(["2"]);
  });
  it("puts the group with the best match first and skips the middle of words", () => {
    const more = [{ key: "d", group: "Sayfalar", label: "Duyurular", detail: "Işık" }, ...items];
    expect(searchItems(more, "isi").map((i) => i.key)).toEqual(["2", "1", "d"]);
    expect(keys("sonel")).toEqual([]);
  });
  it("finds nothing without a query", () => {
    expect(keys("  ")).toEqual([]);
    expect(keys("-")).toEqual([]);
  });
});
