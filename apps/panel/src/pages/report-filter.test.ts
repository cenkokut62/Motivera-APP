import { expect, it } from "vitest";
import { departmentsOf, filterReport } from "./report-filter";

const rows = [
  { full_name: "Işıl Çınar", employee_no: "0007", department: "Üretim" },
  { full_name: "İbrahim Kaya", employee_no: "0012", department: "Çağrı merkezi" },
  { full_name: "Zeynep Acar", employee_no: "0020", department: null },
];

it("lists the departments once, in Turkish order", () => {
  expect(departmentsOf([...rows, rows[0]!])).toEqual(["Çağrı merkezi", "Üretim"]);
});

it("filters by department and by name or number, Turkish letters included", () => {
  expect(filterReport(rows, "", "")).toHaveLength(3);
  expect(filterReport(rows, "Üretim", "")).toEqual([rows[0]]);
  expect(filterReport(rows, "", "IŞIL")).toEqual([rows[0]]);
  expect(filterReport(rows, "", " ibrahim ")).toEqual([rows[1]]);
  expect(filterReport(rows, "", "0020")).toEqual([rows[2]]);
  expect(filterReport(rows, "Üretim", "ibrahim")).toEqual([]);
});

it("reads the holder in the asset report; an item in stock has no person", () => {
  const assets = [{ holder_name: "Işıl Çınar" }, { holder_name: null }];
  expect(filterReport(assets, "", "ışıl")).toEqual([assets[0]]);
  expect(filterReport(assets, "", "null")).toEqual([]);
});
