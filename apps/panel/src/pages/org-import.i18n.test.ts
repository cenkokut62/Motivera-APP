import { expect, it, vi } from "vitest";
import de from "../locales/de";
import type { OrgData } from "./organization";

it("reads the structure sheet with German and with Turkish headers", async () => {
  // Column labels are built when the module is first read, so the catalog goes in before it.
  vi.resetModules();
  const { loadCatalog } = await import("@motivera/ui/i18n");
  loadCatalog("de", de);
  const { parseOrgSheet } = await import("./org-import");
  const org = {
    organizations: [{ id: "o1", name: "Ege Lojistik" }],
    locations: [],
    departments: [],
    teams: [],
    positions: [],
  } as unknown as OrgData;
  for (const head of [
    ["Abteilung", "Stelle"],
    ["Departman", "Pozisyon"],
  ]) {
    const parsed = parseOrgSheet([head, ["Depo", "Depo Sorumlusu"]], org);
    expect(parsed.unknown).toEqual([]);
    expect(parsed.plan.positions).toHaveLength(1);
  }
});
