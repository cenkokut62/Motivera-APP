import { describe, expect, it } from "vitest";
import { formatValue, nextCode, valueError } from "./policy-values";

describe("policy values", () => {
  it("formats with units the Turkish way", () => {
    expect(formatValue({ type: "number", unit: "%" }, 25)).toBe("%25");
    expect(formatValue({ type: "number", unit: "TL" }, 10000)).toBe("10.000 TL");
    expect(formatValue({ type: "range", unit: "ayın günü" }, { min: 1, max: 20 })).toBe(
      "1–20 ayın günü",
    );
    expect(formatValue({ type: "role", unit: null }, "r1", new Map([["r1", "Finans"]]))).toBe(
      "Finans",
    );
    expect(formatValue({ type: "role", unit: null }, "gone")).toBe("Silinmiş rol");
  });

  it("checks values like the database does", () => {
    const opts = { options: ["Belirsiz", "Belirli"] };
    expect(valueError({ type: "number", options: null }, null)).toBe("Bir sayı yazın");
    expect(valueError({ type: "number", options: null }, Number.NaN)).toBe("Bir sayı yazın");
    expect(valueError({ type: "multi_choice", ...opts }, ["Belirsiz"])).toBeNull();
    expect(valueError({ type: "multi_choice", ...opts }, ["Stajyer"])).not.toBeNull();
    expect(valueError({ type: "range", options: null }, { min: 20, max: 1 })).toBe(
      "En az değer en çok değerden büyük olamaz",
    );
    expect(
      valueError({ type: "date_range", options: null }, { from: "2026-01-01", to: "2026-12-31" }),
    ).toBeNull();
  });

  it("suggests the next P- code", () => {
    expect(nextCode([])).toBe("P-01");
    expect(nextCode(["P-02", "P-11", "X"])).toBe("P-12");
  });
});
