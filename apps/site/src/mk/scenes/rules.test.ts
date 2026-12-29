import { describe, expect, it } from "vitest";
import { decideAdvance, decideLeave } from "./rules";

const base = { amount: 9000, installments: 1, net: 32000, days: 400, open: false };

describe("advance scene", () => {
  it("follows the template's routes", () => {
    expect(decideAdvance(base).path).toEqual(["manager"]);
    expect(decideAdvance({ ...base, amount: 5000 }).path).toEqual([]);
    expect(decideAdvance({ ...base, amount: 14000 }).path).toEqual(["manager", "head"]);
    expect(decideAdvance({ ...base, open: true, exception: true }).path).toBeNull();
    expect(decideAdvance({ ...base, days: 45 }).canAsk).toBe(true);
    expect(decideAdvance({ ...base, days: 45, exception: true }).path).toEqual(["manager", "head"]);
  });
});

describe("leave scene", () => {
  it("leaves out the weekend and the holiday", () => {
    expect(decideLeave({ from: 22, to: 26, half: false, balance: 6 }).days).toBe(2);
    expect(decideLeave({ from: 20, to: 20, half: true, balance: 6 }).days).toBe(0.5);
    expect(decideLeave({ from: 19, to: 30, half: false, balance: 6 }).ok).toBe(false);
    expect(decideLeave({ from: 24, to: 25, half: false, balance: 6 }).ok).toBe(false);
  });
});
