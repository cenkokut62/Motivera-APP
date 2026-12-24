import { expect, test } from "vitest";
import { lastPaidDay, transferAmount } from "./plans";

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
