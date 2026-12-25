import { describe, expect, it } from "vitest";
import { CARD_TABS, type Key, SECTIONS, cardGroups, groupWithError } from "./employee-form";

describe("card tabs", () => {
  it("place every section in exactly one tab, so no field is lost", () => {
    for (const s of SECTIONS)
      expect(
        CARD_TABS.filter((t) => t.sections.includes(s.title)),
        s.title,
      ).toHaveLength(1);
  });

  it("drop a tab whose fields are all hidden", () => {
    const personal = new Set(
      SECTIONS.filter((s) =>
        ["İletişim", "Acil durum", "Kişisel bilgiler", "Adres"].includes(s.title),
      ).flatMap((s) => s.fields.map((x) => x.key)),
    );
    const ids = cardGroups((k) => !personal.has(k)).map((g) => g.id);
    expect(ids).not.toContain("iletisim");
    expect(ids).not.toContain("kisisel");
    expect(ids).toContain("kimlik");
  });

  it("find the tab of the first error", () => {
    const groups = cardGroups(() => true);
    const hire = "hire_date" as Key;
    expect(groups[groupWithError(groups, { [hire]: "x" })]!.id).toBe("istihdam");
    expect(groupWithError(groups, {})).toBe(-1);
  });
});
