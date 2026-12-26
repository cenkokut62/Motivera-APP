import { describe, expect, it } from "vitest";
import {
  dropOptional,
  isFresh,
  newWeek,
  same,
  visibleSteps,
  weeklyHours,
} from "./setup-wizard-steps";

describe("setup wizard", () => {
  it("hides the steps of modules the package lacks and of missing rights", () => {
    const all = new Set([
      "settings.edit",
      "org.edit",
      "calendars.manage",
      "employees.create",
      "flows.manage",
    ] as const);
    expect(visibleSteps(all, new Set(["leave", "flows"]))).toHaveLength(6);
    expect(visibleSteps(all, new Set())).toEqual(["firm", "org", "team", "legal"]);
    expect(visibleSteps(new Set(), new Set(["leave", "flows"]))).toEqual([]);
  });

  it("publishes without the optional blanks but keeps the required ones", () => {
    expect(dropOptional("Adres: [Şirket adresi]. Aktarım. [Başka alıcılar varsa yazın.]")).toBe(
      "Adres: [Şirket adresi]. Aktarım.",
    );
  });

  it("counts the week without the lunch break", () => {
    expect(weeklyHours(newWeek())).toBe(40);
  });

  it("matches names the Turkish way", () => {
    expect(same("İDARİ İŞLER ", "idari işler")).toBe(true);
  });

  it("opens by itself only for an untouched firm", () => {
    // Signup already makes the organization, so it says nothing about the owner.
    expect(isFresh([{ key: "organization", done: true }])).toBe(true);
    expect(isFresh([{ key: "employees", done: true }])).toBe(false);
  });
});
