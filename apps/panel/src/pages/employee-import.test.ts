import { describe, expect, it } from "vitest";
import type { CardData } from "./employee-form";
import { importHeaders, normalizePhone, parseDate, parseSheet } from "./employee-import";
import type { OrgData } from "./organization";

const org = {
  organizations: [{ id: "o", name: "Ege Lojistik" }],
  locations: [{ id: "l-izm", name: "İzmir Depo", organization_id: "o" }],
  departments: [
    { id: "d-sat", name: "Satış", organization_id: "o" },
    { id: "d-dep", name: "Depo", organization_id: "o" },
  ],
  teams: [],
  positions: [
    { id: "p-sat", name: "Satış Uzmanı", department_id: "d-sat" },
    { id: "p-dep", name: "Depo Sorumlusu", department_id: "d-dep" },
  ],
  salaryBands: [],
  costCenters: [],
  workCalendars: [],
  people: [],
  customFields: [
    {
      id: "route",
      label: "Servis güzergâhı",
      kind: "select",
      options: ["Bornova", "Buca"],
      personal: false,
      organization_id: null,
      department_id: null,
      listable: true,
      position: 0,
    },
  ],
  filled: null,
} as unknown as OrgData;
const data: CardData = {
  employee: null,
  personal: null,
  people: [{ id: "e-1", first_name: "Ayşe", last_name: "Yıldırım", status: "active" }],
  manager: null,
  org,
};
const head = [
  "Sicil no *",
  "Ad *",
  "Soyad *",
  "Pozisyon *",
  "İşe giriş tarihi *",
  "Cep telefonu *",
  "Doğrudan yönetici",
  "Servis güzergâhı",
  "Ayakkabı",
];

describe("Excel import", () => {
  it("marks required columns and leaves status and sensitive fields out", () => {
    const titles = importHeaders(org, data).map((h) => h.title);
    expect(titles).toContain("Sicil no *");
    expect(titles).toContain("Sözleşme tipi"); // the new card defaults it
    expect(titles).toContain("Servis güzergâhı");
    expect(titles.some((t) => t.startsWith("Durum"))).toBe(false);
    expect(titles.some((t) => t.startsWith("Maaş bandı"))).toBe(false);
  });

  it("reads phones, dates and choices the way people type them", () => {
    expect(normalizePhone("0532 123 45 67")).toBe("+905321234567");
    expect(normalizePhone("5321234567")).toBe("+905321234567");
    expect(normalizePhone("+49 151 2345 6789")).toBe("+4915123456789");
    expect(normalizePhone("123")).toBeNull();
    expect(parseDate(new Date(Date.UTC(2024, 2, 1)))).toBe("2024-03-01");
    expect(parseDate("1.3.2024")).toBe("2024-03-01");
    expect(parseDate("31.02.2024")).toBeNull();

    const { rows, missing, unknown } = parseSheet(
      [
        head,
        [
          "S-010",
          "Elif",
          "Demir",
          "satış uzmanı",
          "01.03.2024",
          "0532 123 45 67",
          "Ayşe Yıldırım",
          "Buca",
          "40",
        ],
      ],
      data,
      { employeeNos: new Set() },
    );
    expect(missing).toEqual([]);
    expect(unknown).toEqual(["Ayakkabı"]);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.payload.employee).toMatchObject({
      employee_no: "S-010",
      position_id: "p-sat",
      hire_date: "2024-03-01",
      contract_type: "indefinite",
      manager_employee_id: "e-1",
      custom: { route: "Buca" },
    });
    expect(rows[0]!.payload.personal).toMatchObject({ mobile_phone: "+905321234567" });
  });

  it("reports each row's problems and skips nothing silently", () => {
    const { rows, missing } = parseSheet(
      [
        head.slice(0, 5),
        ["S-001", "Can", "Öztürk", "Muhasebe", "2024-13-01"],
        ["S-011", "", "Aksoy", "Depo Sorumlusu", "02.01.2025"],
        ["S-011", "Deniz", "Aksoy", "Depo Sorumlusu", "02.01.2025"],
        ["", "", "", "", ""],
      ],
      data,
      { employeeNos: new Set(["S-001"]) },
    );
    expect(missing).toEqual(["Cep telefonu"]);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.errors).toEqual(
      expect.arrayContaining([
        'Pozisyon: "Muhasebe" listede yok',
        "İşe giriş tarihi: Tarih GG.AA.YYYY biçiminde olmalı",
        "Sicil no: S-001 zaten kullanılıyor",
      ]),
    );
    expect(rows[1]!.errors).toContain("Ad: Zorunlu alan");
    expect(rows[2]!.errors).toContain("Sicil no: S-011 zaten kullanılıyor");
  });

  it("reads a country by name or code and fills an empty probation end", () => {
    const { rows } = parseSheet(
      [
        [...head, "Uyruk", "Deneme süresi bitişi"],
        ["S-020", "Elif", "Demir", "Satış Uzmanı", "05.01.2026", "05321234560", "", "", "", "tr"],
        [
          ...["S-021", "Can", "Işık", "Satış Uzmanı", "05.01.2026", "05321234561", "", "", ""],
          ...["Almanya", "20.01.2026"],
        ],
        ["S-022", "Ece", "Ak", "Satış Uzmanı", "05.01.2026", "05321234562", "", "", "", "Mars"],
      ],
      { ...data, org: { ...org, probationPeriod: "P1M" } },
      { employeeNos: new Set() },
    );
    expect(rows.map((r) => (r.payload.personal as Record<string, unknown>).nationality)).toEqual([
      "TR",
      "DE",
      null,
    ]);
    expect(
      rows.map((r) => (r.payload.employee as Record<string, unknown>).probation_end_date),
    ).toEqual(["2026-02-05", "2026-01-20", "2026-02-05"]);
    expect(rows[2]!.errors).toEqual(['Uyruk: "Mars" listede yok']);
  });
});
