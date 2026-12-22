import { expect, it } from "vitest";
import { periodRange } from "./report-period";

it("gives the whole period, across month and year ends", () => {
  const jan3 = new Date(2027, 0, 3); // Sunday
  expect(periodRange("this_year", jan3)).toEqual({ from: "2027-01-01", to: "2027-12-31" });
  expect(periodRange("this_month", new Date(2028, 1, 10))).toEqual({
    from: "2028-02-01",
    to: "2028-02-29",
  });
  expect(periodRange("last_month", jan3)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(periodRange("last_week", jan3)).toEqual({ from: "2026-12-21", to: "2026-12-27" });
  expect(periodRange("last_week", new Date(2027, 0, 4))).toEqual({
    from: "2026-12-28",
    to: "2027-01-03",
  });
});
