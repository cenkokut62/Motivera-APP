import { describe, expect, it } from "vitest";
import { formatValue, nextCode, sentenceParts, valueError } from "./policy-values";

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

  it("shows choice values by their labels", () => {
    const labels = { indefinite: "Belirsiz süreli", fixed_term: "Belirli süreli" };
    expect(
      formatValue({ type: "multi_choice", unit: null, option_labels: labels }, [
        "indefinite",
        "fixed_term",
      ]),
    ).toBe("Belirsiz süreli, Belirli süreli");
    expect(formatValue({ type: "choice", unit: null }, "hr")).toBe("hr");
  });

  it("splits a rule sentence around its value", () => {
    expect(
      sentenceParts({ label: "Asgari tutar", sentence: "Bir avans en az {value} olabilir." }),
    ).toEqual(["Bir avans en az ", " olabilir."]);
    expect(sentenceParts({ label: "Asgari tutar", sentence: null })).toEqual([
      "Asgari tutar: ",
      "",
    ]);
    expect(sentenceParts({ label: "X", sentence: "Kural geçerli" })).toEqual([
      "Kural geçerli ",
      "",
    ]);
  });

  it("suggests the next P- code", () => {
    expect(nextCode([])).toBe("P-01");
    expect(nextCode(["P-02", "P-11", "X"])).toBe("P-12");
  });
});
