import { expect, it } from "vitest";
import { countBy, filterRows } from "./report-filter";

const kinds = {
  name: "person",
  department: "pick",
  hired: "date",
  balance: "number",
  month: "month",
} as const;
const rows = [
  {
    name: "Işıl Çınar",
    department: "Üretim",
    hired: "2024-03-01",
    balance: -2,
    month: "2026-11-01",
  },
  { name: "Ali Kaya", department: "Depo", hired: "2026-01-15", balance: 14, month: "2026-12-01" },
  { name: "Ece Ak", department: null, hired: null, balance: null, month: "2026-12-01" },
];
const names = (chosen: Record<string, string[]>, query = "") =>
  filterRows(rows, kinds, chosen, query, (r) => String(r.name)).map((r) => r.name);

it("searches with Turkish rules", () => {
  expect(names({}, "IŞIL")).toEqual(["Işıl Çınar"]);
  expect(names({}, "isil cinar")).toEqual(["Işıl Çınar"]);
});

it("keeps rows that pass every filter", () => {
  expect(names({ department: ["Depo", "Üretim"], balance: ["0", ""] })).toEqual(["Ali Kaya"]);
  expect(names({ balance: ["", "0"] })).toEqual(["Işıl Çınar"]);
  expect(names({ hired: ["2025-01-01", "2026-12-31"] })).toEqual(["Ali Kaya"]);
  expect(names({ month: ["2026-12-05", ""] })).toEqual(["Ali Kaya", "Ece Ak"]);
});

it("ignores empty filters and columns the report lacks", () => {
  expect(names({ department: [], hired: ["", ""], gone: ["x"] })).toHaveLength(3);
});

it("counts or sums by a column", () => {
  expect(countBy(rows, "department")).toEqual([
    { value: "Depo", count: 1 },
    { value: "Üretim", count: 1 },
  ]);
  expect(countBy(rows, "department", "balance")[0]).toEqual({ value: "Depo", count: 14 });
});
