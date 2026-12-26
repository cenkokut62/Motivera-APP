import { beforeAll, describe, expect, it, vi } from "vitest";
import de from "../locales/de";
import type { CardData } from "./employee-form";
import type { OrgData } from "./organization";

// Labels are built when a module is first read, so the catalog goes in before the imports.
let lib: typeof import("./employee-import");
let docs: typeof import("./documents");

beforeAll(async () => {
  vi.resetModules();
  const { loadCatalog } = await import("@motivera/ui/i18n");
  loadCatalog("de", de);
  lib = await import("./employee-import");
  docs = await import("./documents");
});

// A custom field with the Turkish name of a built-in column ("Okul").
const org = {
  organizations: [{ id: "o", name: "Ege Lojistik" }],
  locations: [],
  departments: [{ id: "d", name: "Depo", organization_id: "o" }],
  teams: [],
  positions: [{ id: "p", name: "Depo Sorumlusu", department_id: "d" }],
  salaryBands: [],
  costCenters: [],
  workCalendars: [],
  people: [],
  customFields: [
    {
      id: "school2",
      label: "Okul",
      kind: "text",
      options: null,
      personal: false,
      organization_id: null,
      department_id: null,
      listable: true,
      position: 0,
    },
  ],
  filled: null,
} as unknown as OrgData;
const data: CardData = { employee: null, personal: null, people: [], manager: null, org };

describe("Excel import in another language", () => {
  it.each([
    [
      "Turkish",
      ["Sicil no *", "Ad *", "Cinsiyet", "Medeni durum", "Uyruk", "Okul", "Okul (ek alan)"],
      "Kadın",
      "Bekâr",
      "Türkiye",
    ],
    [
      "German",
      [
        "Personalnummer *",
        "Vorname *",
        "Geschlecht",
        "Familienstand",
        "Staatsangehörigkeit",
        "Schule",
        "Okul (ek alan)",
      ],
      "Weiblich",
      "Ledig",
      "Türkei",
    ],
  ])("reads %s headers and values", (_, head, gender, marital, country) => {
    const { rows, unknown } = lib.parseSheet(
      [head, ["7", "Ece", gender, marital, country, "Marmara", "Ege"]],
      data,
      { employeeNos: new Set() },
    );
    expect(unknown).toEqual([]);
    expect(rows[0]!.form).toMatchObject({
      employee_no: "7",
      first_name: "Ece",
      gender: "female",
      marital_status: "single",
      nationality: "TR",
      school: "Marmara",
      "cw.school2": "Ege",
    });
  });

  it("stores a document type in Turkish whatever language it was typed in", () => {
    expect(docs.storedKind("Arbeitsvertrag")).toBe("İş sözleşmesi");
    expect(docs.storedKind("Ausweis")).toBe("Kimlik");
    expect(docs.storedKind(" Servis formu ")).toBe("Servis formu");
  });
});
