import { describe, expect, it } from "vitest";
import { entryLabel, fmtDays, parseDays } from "./leave";

describe("leave days", () => {
  it("reads whole and half days, comma or dot", () => {
    expect(parseDays("14")).toBe(14);
    expect(parseDays("0,5")).toBe(0.5);
    expect(parseDays("-2")).toBe(-2);
  });
  it("refuses zero, other fractions, words and a negative opening", () => {
    expect(parseDays("0")).toBeNull();
    expect(parseDays("1,3")).toBeNull();
    expect(parseDays("on")).toBeNull();
    expect(parseDays("-1", true)).toBeNull();
    expect(parseDays("0", true)).toBe(0);
  });
  it("shows Turkish numbers and labels", () => {
    expect(fmtDays(12.5)).toBe("12,5");
    expect(entryLabel({ kind: "adjust", note: "düzeltme" })).toBe("Düzeltme · düzeltme");
    expect(entryLabel({ kind: "used", note: null })).toBe("İzin kullanımı");
  });
});
