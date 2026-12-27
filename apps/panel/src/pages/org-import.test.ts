import { describe, expect, it } from "vitest";
import { parseOrgSheet } from "./org-import";
import type { OrgData } from "./organization";

const org: OrgData = {
  organizations: [{ id: "o1", name: "Kaya Tekstil" }],
  locations: [{ id: "l1", name: "Merkez", organization_id: "o1" }],
  departments: [{ id: "d1", name: "Yönetim", organization_id: "o1" }],
  teams: [],
  positions: [
    {
      id: "p1",
      name: "Genel Müdür",
      department_id: "d1",
      team_id: null,
      location_id: null,
      parent_position_id: null,
      headcount: 1,
    },
  ],
  salaryBands: [],
  costCenters: [],
  workCalendars: [],
  people: [],
  customFields: [],
  filled: null,
};
const HEAD = [
  "Organizasyon",
  "Departman",
  "Ekip",
  "Lokasyon",
  "Pozisyon",
  "Bağlı olduğu pozisyon",
  "Kadro",
];

describe("org structure import", () => {
  it("refuses a row that could mean either of two units with one name", () => {
    const twice = {
      ...org,
      departments: [...org.departments, { id: "d2", name: "Yönetim", organization_id: "o1" }],
    };
    const { rows } = parseOrgSheet([HEAD, ["", "Yönetim", "", "", "Asistan", "", ""]], twice);
    expect(rows[0]!.errors).toHaveLength(1);
  });

  it("reuses what exists and links parents created later in the file", () => {
    const { rows, plan } = parseOrgSheet(
      [
        HEAD,
        ["", "Lojistik", "Sevkiyat", "Manisa Depo", "Sevkiyat Sorumlusu", "Lojistik Müdürü", 3],
        ["", "lojistik", "", "merkez", "Lojistik Müdürü", "Genel Müdür", ""],
        ["", "Yönetim", "", "", "Asistan", "", ""],
      ],
      org,
    );
    expect(rows.every((r) => r.errors.length === 0)).toBe(true);
    expect(plan.organizations).toEqual([]);
    expect(plan.departments.map((d) => d.name)).toEqual(["Lojistik"]);
    expect(plan.locations.map((l) => l.name)).toEqual(["Manisa Depo"]);
    expect(plan.teams).toHaveLength(1);
    const [clerk, head, asst] = plan.positions;
    expect(clerk!.parent).toEqual({ new: head!.key });
    expect(clerk!.headcount).toBe(3);
    expect(head!.parent).toEqual({ id: "p1" });
    expect(head!.location).toEqual({ id: "l1" });
    expect(asst!.department).toEqual({ id: "d1" });
  });

  it("keeps broken rows and what depends on them out of the plan", () => {
    const { rows, plan } = parseOrgSheet(
      [
        HEAD,
        ["", "Yönetim", "", "", "Genel Müdür", "", ""],
        ["", "Satış", "", "", "Satış Müdürü", "Yok Böyle", ""],
        ["", "Satış", "", "", "Saha Satış Uzmanı", "Satış Müdürü", "0"],
        ["", "Satış", "", "", "Bölge Sorumlusu", "Satış Müdürü", ""],
        ["", "", "Ekip A", "", "", "", ""],
      ],
      org,
    );
    expect(rows.map((r) => r.errors[0] ?? "")).toEqual([
      "Bu pozisyon bu departmanda zaten var",
      "Bağlı olduğu pozisyon bulunamadı",
      "Kadro 1 ile 10000 arasında tam sayı olmalı",
      "Bağlı olduğu pozisyon bulunamadı",
      "Ekip için departman yazın",
    ]);
    expect(plan.positions).toEqual([]);
    expect(plan.departments).toEqual([]);
  });

  it("puts new departments under existing or new ones, in any order", () => {
    const head = ["Departman", "Üst departman", "Pozisyon"];
    const { rows, plan } = parseOrgSheet(
      [
        head,
        ["Bayi", "", "Bayi Sorumlusu"],
        ["Bayi", "Satış", ""],
        ["Satış", "yönetim", ""],
        ["Yönetim", "Satış", "Asistan"],
        ["Depo", "Depo", ""],
        ["Bayi", "Yönetim", ""],
        ["Filo", "Lojistik", ""],
        ["Garaj", "Filo", ""],
      ],
      org,
    );
    expect(rows.map((r) => r.errors[0] ?? "")).toEqual([
      "",
      "",
      "",
      "Bu departman zaten var: üst departmanını şemadan değiştirin",
      "Departman kendi altında olamaz",
      "Bu departman için dosyada iki farklı üst departman yazıyor",
      "Üst departman bulunamadı",
      "Üst departman bulunamadı",
    ]);
    const [dealer, sales] = plan.departments;
    expect(plan.departments).toHaveLength(2);
    expect(dealer!.parent).toEqual({ new: sales!.key });
    expect(sales!.parent).toEqual({ id: "d1" });
  });

  it("reports a missing department column", () => {
    expect(parseOrgSheet([["Pozisyon"], ["Muhasebe Uzmanı"]], org).missing).toEqual(["Departman"]);
  });
});
