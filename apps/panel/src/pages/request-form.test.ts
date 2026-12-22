import { describe, expect, it } from "vitest";
import { type FormField, cleanValues, isVisible } from "./request-form";

const city: FormField = {
  key: "sehir",
  label: "Şehir",
  type: "text",
  show_if: { op: "eq", args: [{ var: "input.tur" }, "Seyahat"] },
};

describe("request form", () => {
  it("shows a conditional field only when its condition holds", () => {
    expect(isVisible(city, { tur: "Seyahat" })).toBe(true);
    expect(isVisible(city, { tur: "Genel" })).toBe(false);
  });
  it("shows a field whose condition it cannot read", () => {
    expect(isVisible({ ...city, show_if: { op: "gt", args: [1, 2] } }, {})).toBe(true);
  });
  it("drops hidden and empty values and turns numbers into numbers", () => {
    const fields: FormField[] = [
      { key: "tutar", label: "Tutar", type: "money" },
      { key: "tur", label: "Tür", type: "list" },
      city,
    ];
    expect(cleanValues(fields, { tutar: "250.5", tur: "Genel", sehir: "Ankara" })).toEqual({
      tutar: 250.5,
      tur: "Genel",
    });
    expect(cleanValues(fields, { tutar: "", tur: "Seyahat", sehir: "Ankara" })).toEqual({
      tur: "Seyahat",
      sehir: "Ankara",
    });
  });

  it("sends the filled expense lines without the file name", () => {
    const f: FormField = { key: "masraflar", label: "Masraflar", type: "expense_lines" };
    const lines = [
      {
        category: "Yemek",
        date: "2026-12-20",
        amount: "120.5",
        currency: "TRY",
        file: "a/b/c.pdf",
        fileName: "fiş.pdf",
      },
      { currency: "USD" },
    ];
    expect(cleanValues([f], { masraflar: lines })).toEqual({
      masraflar: [
        {
          category: "Yemek",
          date: "2026-12-20",
          amount: 120.5,
          currency: "TRY",
          file: "a/b/c.pdf",
        },
      ],
    });
    expect(cleanValues([f], { masraflar: [{ currency: "TRY" }] })).toEqual({});
  });

  it("sends a consent only when ticked", () => {
    const consent: FormField = {
      key: "onay",
      label: "Okudum, onaylıyorum",
      type: "consent",
      required: true,
    };
    expect(cleanValues([consent], { onay: true })).toEqual({ onay: true });
    expect(cleanValues([consent], { onay: false })).toEqual({});
  });
});
