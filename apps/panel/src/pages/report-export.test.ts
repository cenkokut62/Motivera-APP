import { toCsv } from "@motivera/ui/csv";
import { expect, it } from "vitest";
import { csvValue, excelCell } from "./report-defs";

const balance = { key: "balance", label: "Kalan", kind: "number" } as const;
const hired = { key: "hired", label: "İşe giriş", kind: "date" } as const;

it("keeps numbers as numbers and dates as dates", () => {
  expect(csvValue(balance, { balance: -1250.5 })).toBe("-1250,5");
  expect(excelCell(balance, { balance: -2 })).toEqual({ value: -2, type: Number });
  expect(excelCell(hired, { hired: "2024-03-12" })).toEqual({
    value: new Date(Date.UTC(2024, 2, 12)),
    type: Date,
    format: "dd.mm.yyyy",
  });
  expect(excelCell(balance, { balance: null })).toBeNull();
});

it("quotes formulas but not a negative number", () => {
  const line = toCsv(["a", "b"], [["-2", "-1+1"]]).split("\n")[1];
  expect(line).toContain("-2");
  expect(line).not.toContain("'-2");
  expect(line).toContain("'-1+1");
});
