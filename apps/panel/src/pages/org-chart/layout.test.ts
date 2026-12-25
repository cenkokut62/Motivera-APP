import { describe, expect, it } from "vitest";
import type { OrgData } from "../organization";
import { departmentRows, layoutDepartments, locationCode, staffing } from "./layout";

const pos = (
  id: string,
  department_id: string,
  parent_position_id: string | null,
  team_id: string | null = null,
  name = id,
) => ({
  id,
  name,
  department_id,
  team_id,
  location_id: null,
  parent_position_id,
  headcount: null,
});

const data: OrgData = {
  organizations: [
    { id: "o1", name: "Yıldız Gıda" },
    { id: "o2", name: "Yıldız Lojistik" },
  ],
  locations: [],
  departments: [
    { id: "sat", name: "Satış", organization_id: "o1" },
    { id: "ik", name: "İnsan Kaynakları", organization_id: "o1" },
    { id: "lj", name: "Depo", organization_id: "o2" },
  ],
  teams: [{ id: "bayi", name: "Bayi Satış", department_id: "sat" }],
  positions: [
    pos("gm", "ik", null, null, "Genel Müdür"),
    pos("sm", "sat", "gm", null, "Satış Müdürü"),
    pos("bs", "sat", "sm", "bayi", "Bölge Satış Sorumlusu"),
    pos("ss", "sat", "bs", "bayi", "Saha Satış Uzmanı"),
    pos("dp", "lj", "gm", null, "Depo Şefi"),
  ],
  salaryBands: [],
  costCenters: [],
  workCalendars: [],
  people: [],
  customFields: [],
  filled: null,
};

describe("layoutDepartments", () => {
  const d = (id: string, parent_department_id: string | null = null, organization_id = "o1") => ({
    id,
    name: id,
    organization_id,
    parent_department_id,
  });
  const at = (departments: OrgData["departments"]) => {
    const { nodes, edges } = layoutDepartments({ ...data, departments }, "o1");
    return { edges, node: (id: string) => nodes.find((n) => n.id === id)! };
  };

  it("hangs departments from the company and from each other", () => {
    const { node, edges } = at([d("a"), d("b", "a"), d("c", "a"), d("e"), d("x", null, "o2")]);
    expect(edges.map((e) => e.id)).toEqual(["o1->a", "a->b", "a->c", "o1->e"]);
    expect(node("a").x).toBeGreaterThan(node("o1").x);
    expect(node("b").x).toBeGreaterThan(node("a").x);
    expect(node("b").y).toBe(node("a").y);
    expect(node("x")).toBeUndefined();
  });

  it("never puts two cards on the same place", () => {
    const { node } = at([d("a"), d("b", "a"), d("c", "b"), d("d", "a"), d("e"), d("f")]);
    const spots = ["o1", "a", "b", "c", "d", "e", "f"].map((id) => `${node(id).x}:${node(id).y}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it("still shows departments in a cycle", () => {
    const { node } = at([d("a", "b"), d("b", "a")]);
    expect(node("a") && node("b")).toBeTruthy();
  });
});

describe("locationCode", () => {
  it("uses the first three letters of the first word, Turkish upper case", () => {
    expect(locationCode("İstanbul Merkez")).toBe("İST");
    expect(locationCode("izmir Fabrika")).toBe("İZM");
  });
});

describe("staffing", () => {
  it("shows the plan when people are not visible", () => {
    expect(staffing(3, null)).toEqual({ text: "3 kişilik", over: false });
    expect(staffing(null, null)).toEqual({ text: "", over: false });
  });
  it("counts holders and flags a position over its headcount", () => {
    expect(staffing(2, 2)).toEqual({ text: "2 / 2 kişi", over: false });
    expect(staffing(2, 3)).toEqual({ text: "3 / 2 kişi", over: true });
    expect(staffing(null, 5)).toEqual({ text: "5 kişi", over: false });
  });
});

describe("departmentRows", () => {
  const org = {
    departments: [
      { id: "top", name: "Yönetim", parent_department_id: null, manager_employee_id: null },
      { id: "s", name: "Satış", parent_department_id: "top", manager_employee_id: "e1" },
      { id: "f", name: "Finans", parent_department_id: "top", manager_employee_id: null },
      { id: "k", name: "Saha", parent_department_id: "s", manager_employee_id: null },
    ],
    positions: [
      { id: "gm", name: "Genel Müdür", department_id: "top", parent_position_id: null },
      { id: "a", name: "Asistan", department_id: "s", parent_position_id: "m" },
      { id: "m", name: "Müdür", department_id: "s", parent_position_id: "gm" },
      { id: "x", name: "Analist", department_id: "s", parent_position_id: "fm" },
      { id: "fm", name: "Finans Müdürü", department_id: "f", parent_position_id: "gm" },
      { id: "z", name: "Bağsız", department_id: "f", parent_position_id: null },
      { id: "k", name: "Temsilci", department_id: "k", parent_position_id: "gm", team_id: "t" },
    ],
    teams: [{ id: "t", name: "Saha Ekibi", department_id: "k" }],
    people: [{ id: "e1", name: "Selin Koç", position_id: "m" }],
  } as unknown as OrgData;

  it("lists the manager first, others under it, and names a line the tree does not show", () => {
    expect(departmentRows(org, "s").map((r) => [r.position.id, r.depth, r.reportsTo])).toEqual([
      ["m", 0, undefined],
      ["a", 1, undefined],
      ["x", 0, "Finans Müdürü"],
    ]);
  });

  it("names a skipped level and a missing line, and keeps the team", () => {
    // Saha is under Satış, yet its role reports straight to the general manager.
    expect(departmentRows(org, "k")[0]).toMatchObject({
      reportsTo: "Genel Müdür",
      team: "Saha Ekibi",
    });
    expect(departmentRows(org, "f").map((r) => [r.position.id, r.reportsTo])).toEqual([
      ["z", null],
      ["fm", undefined],
    ]);
  });
});
