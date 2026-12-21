import { describe, expect, it } from "vitest";
import type { OrgData } from "../organization";
import { layoutOrg, locationCode, staffing } from "./layout";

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

describe("layoutOrg", () => {
  const { nodes, edges } = layoutOrg(data, "o1");
  const node = (id: string) => nodes.find((n) => n.id === id)!;

  it("puts positions nobody reports to on the top row", () => {
    expect(node("gm").parentId).toBeUndefined();
    expect(node("gm").position.y).toBe(0);
    expect(node("d:sat").position.y).toBeGreaterThan(node("gm").position.y + node("gm").height);
  });

  it("nests teams in departments and positions in teams, managers first", () => {
    expect(node("sm").parentId).toBe("d:sat");
    expect(node("t:bayi").parentId).toBe("d:sat");
    expect(node("bs").parentId).toBe("t:bayi");
    expect(node("bs").position.y).toBeLessThan(node("ss").position.y);
    const team = node("t:bayi");
    expect(node("ss").position.y + node("ss").height).toBeLessThanOrEqual(team.height);
  });

  it("lists every parent before its children", () => {
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    for (const n of nodes)
      if (n.parentId) expect(index.get(n.parentId)!).toBeLessThan(index.get(n.id)!);
  });

  it("shows only the chosen organization", () => {
    expect(nodes.some((n) => n.id === "dp" || n.id === "d:lj")).toBe(false);
    expect(layoutOrg(data, "o2").nodes.find((n) => n.id === "dp")!.position.y).toBe(0);
  });

  it("draws a rail inside a department and a curve from the top row", () => {
    expect(edges.find((e) => e.target === "sm")).toMatchObject({ source: "gm", rail: false });
    expect(edges.find((e) => e.target === "ss")).toMatchObject({ source: "bs", rail: true });
  });

  it("survives a cycle", () => {
    const cyclic = {
      ...data,
      positions: [pos("a", "sat", "b"), pos("b", "sat", "a")],
    };
    const ids = layoutOrg(cyclic, "o1").nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(["a", "b"]));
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
    expect(staffing(3, null)).toEqual({ text: "Kadro 3", over: false });
    expect(staffing(null, null)).toEqual({ text: "Kadro sınırsız", over: false });
  });
  it("counts holders and flags a position over its headcount", () => {
    expect(staffing(2, 2)).toEqual({ text: "2 / 2 dolu", over: false });
    expect(staffing(2, 3)).toEqual({ text: "3 / 2 dolu", over: true });
    expect(staffing(null, 5)).toEqual({ text: "5 kişi · kadro sınırsız", over: false });
  });
});
