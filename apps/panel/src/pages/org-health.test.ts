import { describe, expect, it } from "vitest";
import {
  departmentsBelow,
  managerLabel,
  managerOptions,
  orgChecks,
  orgIssues,
  positionsBelow,
} from "./org-health";
import type { OrgData } from "./organization";

const pos = (id: string, parent: string | null, headcount: number | null = null, dept = "sat") => ({
  id,
  name: id.toUpperCase(),
  department_id: dept,
  team_id: null,
  location_id: null,
  parent_position_id: parent,
  headcount,
});
const data: OrgData = {
  organizations: [{ id: "o1", name: "Yıldız Gıda" }],
  locations: [],
  departments: [
    { id: "sat", name: "Satış", organization_id: "o1", manager_employee_id: "e1" },
    { id: "ure", name: "Üretim", organization_id: "o1" },
    { id: "dep", name: "Depo", organization_id: "o2" },
  ],
  teams: [],
  positions: [
    pos("tek", null),
    pos("gm", null, 1),
    pos("sm", "gm", 1),
    pos("uz", "sm", 4),
    pos("diger", null, 5, "dep"),
  ],
  salaryBands: [],
  costCenters: [],
  workCalendars: [],
  customFields: [],
  people: [{ id: "e1", name: "Selin Koç", position_id: "gm" }],
  filled: { gm: 1, sm: 2, uz: 1 },
};

describe("orgIssues", () => {
  const issues = orgIssues(data, "o1");
  it("names each gap of this organization once", () => {
    expect(issues.map((i) => `${i.kind}:${i.id}`)).toEqual([
      "manager:tek",
      "head:ure",
      "empty:ure",
      "over:sm",
    ]);
  });
  it("leaves staff questions out when the viewer cannot see people", () => {
    const kinds = orgIssues({ ...data, filled: null, people: [] }, "o1").map((i) => i.kind);
    expect(kinds).toEqual(["manager", "empty"]);
  });
});

it("counts the answers a complete structure has, never fewer than are missing", () => {
  expect(orgChecks(data, "o1")).toBe(2 * 2 + 4 + 3);
});

it("finds everyone below, also in a cycle the database should never hold", () => {
  expect([...positionsBelow(data.positions, "gm")].sort()).toEqual(["sm", "uz"]);
  expect([...positionsBelow([pos("a", "b"), pos("b", "a")], "a")]).toEqual(["b"]);
});

it("finds the departments under a department at any depth", () => {
  const d = (id: string, parent_department_id: string | null) => ({
    id,
    name: id,
    organization_id: "o1",
    parent_department_id,
  });
  const list = [d("a", null), d("b", "a"), d("c", "b"), d("x", null)];
  expect([...departmentsBelow(list, "a")].sort()).toEqual(["b", "c"]);
});

it("offers managers who are not below, and names the other company", () => {
  const two = {
    ...data,
    organizations: [...data.organizations, { id: "o2", name: "Yıldız Depo" }],
  };
  expect(managerOptions(two, "o1", "gm")).toEqual([
    ["tek", "TEK"],
    ["diger", "DIGER, Yıldız Depo"],
  ]);
});

it("adds the person's name when one person holds the position", () => {
  expect(managerLabel(data, data.positions[1]!)).toBe("GM (Selin Koç)");
  expect(managerLabel(data, data.positions[2]!)).toBe("SM");
});
