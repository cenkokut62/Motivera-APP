import { describe, expect, it } from "vitest";
import { parseMoney } from "../lib/money";
import { dueBy, nextMonth, type Installment } from "./advances";

const row = (month: string, deducted_on: string | null = null): Installment => ({
  id: month,
  advance_id: "a",
  seq: 1,
  month,
  amount: 100,
  deducted_on,
});

describe("advance deductions", () => {
  it("starts the month after the payment, over the year end too", () => {
    expect(nextMonth("2026-12-31")).toBe("2027-01-01");
    expect(nextMonth("2027-01-05")).toBe("2027-02-01");
  });

  it("lists what is due, including late ones, and not confirmed or later ones", () => {
    const rows = [
      row("2026-11-01"),
      row("2026-12-01"),
      row("2027-01-01"),
      row("2026-10-01", "2026-10-30"),
    ];
    expect(dueBy(rows, "2026-12").map((r) => r.month)).toEqual(["2026-11-01", "2026-12-01"]);
  });
});

describe("money typed in Turkish", () => {
  it("reads thousands dots and the decimal comma", () => {
    expect(["12.500", "12.500,50", "12500.5", "1.250.000", ""].map(parseMoney)).toEqual([
      12500,
      12500.5,
      12500.5,
      1250000,
      null,
    ]);
    expect(parseMoney("on bin")).toBeNaN();
  });
});
