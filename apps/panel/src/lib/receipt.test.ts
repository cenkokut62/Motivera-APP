import { describe, expect, it } from "vitest";
import { guessReceipt } from "./receipt";

const today = new Date("2027-01-10T00:00:00Z");

describe("receipt guess", () => {
  it("takes the total, not the tax or the subtotal", () => {
    const text =
      "MARKET A.Ş.\nTarih: 05.01.2027 Saat: 12:40\nARA TOPLAM *1.150,00\nTOPKDV *84,50\nTOPLAM *1.234,50";
    expect(guessReceipt(text, today)).toEqual({ amount: 1234.5, date: "2027-01-05" });
  });

  it("prefers the grand total and reads a point for the cents", () => {
    expect(guessReceipt("Toplam 90.00\nGenel Toplam 108.00 TL", today)).toEqual({ amount: 108 });
  });

  it("reads an ungrouped amount whole and passes over a discount", () => {
    expect(guessReceipt("TOPLAM 1234,50", today)).toEqual({ amount: 1234.5 });
    expect(guessReceipt("TOPLAM 1234.50\nİNDİRİM TUTARI 10,00", today)).toEqual({ amount: 1234.5 });
  });

  it("guesses nothing from a future or impossible date and a text without a total", () => {
    expect(guessReceipt("31.02.2026 ve 01.03.2027\n45,00", today)).toEqual({});
  });
});
