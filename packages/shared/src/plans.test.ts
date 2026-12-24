import { expect, test } from "vitest";
import {
  couponFits,
  couponSchema,
  lastPaidDay,
  restOfPeriod,
  transferAmount,
  transferDiscount,
} from "./plans";

test("a period ends the day before the next one starts", () => {
  expect(lastPaidDay("2026-12-24", 1)).toBe("2027-01-23");
  expect(lastPaidDay("2027-01-01", 1)).toBe("2027-01-31");
  expect(lastPaidDay("2027-01-01", 12)).toBe("2027-12-31");
  expect(lastPaidDay("2027-11-15", 3)).toBe("2028-02-14");
});

test("a day the last month lacks ends with that month", () => {
  expect(lastPaidDay("2027-01-31", 1)).toBe("2027-02-28");
  expect(lastPaidDay("2028-01-31", 1)).toBe("2028-02-29");
});

test("a year has its own price, the rest is months", () => {
  const plan = { monthlyPrice: 10_000, yearlyPrice: 100_000 };
  expect(transferAmount(plan, 5, 3)).toBe(150_000);
  expect(transferAmount(plan, 5, 12)).toBe(500_000);
});

test("a coupon has months only when it is counted in months", () => {
  const ok = (duration: string, months: number | null) =>
    couponSchema.safeParse({ name: "Hoş geldiniz", percent: 20, duration, months }).success;
  expect([ok("once", null), ok("forever", null), ok("months", 3)]).toEqual([true, true, true]);
  expect([ok("once", 3), ok("months", null)]).toEqual([false, false]);
});

test("months that do not fill a year do not fit a yearly payment", () => {
  const months = (n: number) => ({ percent: 20, duration: "months" as const, months: n });
  expect([couponFits(months(3), "year"), couponFits(months(3), "month")]).toEqual([false, true]);
  expect(couponFits(months(12), "year")).toBe(true);
  expect(couponFits({ percent: 20, duration: "once", months: null }, "year")).toBe(true);
});

test("a coupon in months takes nothing off the months after it", () => {
  const three = { percent: 20, duration: "months" as const, months: 3, until: null };
  const from = "2026-12-24";
  expect(transferDiscount(three, 100_000, 1, from)).toBe(20_000);
  expect(transferDiscount(three, 600_000, 6, from)).toBe(60_000);
  // One month left of it.
  expect(transferDiscount({ ...three, until: "2027-01-24" }, 300_000, 3, from)).toBe(20_000);
  expect(transferDiscount({ ...three, until: "2027-02-28" }, 200_000, 2, "2027-01-31")).toBe(
    20_000,
  );
  const whole = { percent: 20, months: null, until: null };
  expect(transferDiscount({ ...whole, duration: "once" }, 600_000, 6, from)).toBe(120_000);
  expect(transferDiscount({ ...whole, duration: "forever" }, 600_000, 6, from)).toBe(120_000);
});

test("more seats cost what is left of the period", () => {
  const [a, b] = ["2027-01-01T00:00:00Z", "2027-01-31T00:00:00Z"];
  const at = (day: number) => Date.UTC(2027, 0, day);
  expect(restOfPeriod(30_000, a, b, at(1))).toBe(30_000);
  expect(restOfPeriod(30_000, a, b, at(21))).toBe(10_000);
  // Renewed meanwhile, or no period: never negative or endless.
  expect(restOfPeriod(30_000, a, b, at(40))).toBe(0);
  expect(restOfPeriod(30_000, a, a, at(1))).toBe(0);
});
