import { PERMISSIONS, type PermissionKey } from "@motivera/shared";
import { describe, expect, it } from "vitest";
import { ALL_KEYS, AREAS, bulkKeys } from "./roles-areas";

describe("role editor", () => {
  it("lists every permission module exactly once", () => {
    const listed = AREAS.flatMap(([, modules]) => modules).sort();
    const modules = [...new Set(ALL_KEYS.map((k) => PERMISSIONS[k].module))].sort();
    expect(listed).toEqual(modules);
  });

  it("never opens sensitive or unheld permissions in bulk, but closes them", () => {
    const keys: PermissionKey[] = [
      "employees.view",
      "employees.create",
      "employees.payroll.view",
      "employees.discipline.view",
    ];
    const may = (k: PermissionKey) => k !== "employees.create";
    expect(bulkKeys(keys, new Set(), may, true)).toEqual(["employees.view"]);
    expect(bulkKeys(keys, new Set(keys), may, false)).toEqual([
      "employees.view",
      "employees.payroll.view",
      "employees.discipline.view",
    ]);
  });
});
