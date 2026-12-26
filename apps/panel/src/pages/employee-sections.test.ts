import { describe, expect, it } from "vitest";
import { lifeline } from "./employee-dates";
import { CARD_TABS, type Form } from "./employee-form";
import { cardSections } from "./employee-sections";

describe("card sections", () => {
  it("reach every tab exactly once", () => {
    const extra = [
      "ozet",
      "ucret",
      "saglik",
      "disiplin",
      "belgeler",
      "avans",
      "izin",
      "zimmet",
      "surecler",
    ];
    const all = [...CARD_TABS.map((t) => t.id), ...extra];
    expect(
      cardSections(all)
        .flatMap((s) => s.tabs)
        .sort(),
    ).toEqual([...all].sort());
  });

  it("leave out a section with nothing in it", () => {
    expect(cardSections(["ozet", "kimlik"]).map((s) => s.id)).toEqual(["ozet", "bilgiler"]);
  });
});

describe("lifeline", () => {
  const form = (over: Partial<Record<string, string>>) =>
    ({ hire_date: "2023-09-04", status: "active", ...over }) as unknown as Form;
  const kinds = (f: Form, today = "2026-12-26") =>
    lifeline(f, today).map((s) => `${s.kind}:${s.on}`);

  it("runs from hiring through today to the next anniversary", () => {
    expect(kinds(form({ probation_end_date: "2023-11-04" }))).toEqual([
      "hire:2023-09-04",
      "probation:2023-11-04",
      "today:2026-12-26",
      "anniversary:2027-09-04",
    ]);
    expect(lifeline(form({}), "2026-12-26").at(-1)!.years).toBe(4);
  });

  it("shows a contract that ends before the anniversary", () => {
    const f = form({ contract_type: "fixed_term", contract_end_date: "2027-03-01" });
    expect(kinds(f).at(-1)).toBe("contract:2027-03-01");
  });

  it("does not count the hiring day as an anniversary", () => {
    expect(lifeline(form({}), "2023-09-04").at(-1)).toMatchObject({ on: "2024-09-04", years: 1 });
  });

  it("ends at the leaving day, and is empty without a hire date", () => {
    expect(kinds(form({ status: "left", leave_date: "2025-01-31" }))).toEqual([
      "hire:2023-09-04",
      "leave:2025-01-31",
    ]);
    expect(lifeline(form({ hire_date: "" }), "2026-12-26")).toEqual([]);
  });

  it("shows only the hiring day for someone not yet started", () => {
    expect(kinds(form({ hire_date: "2027-01-04" }))).toEqual(["hire:2027-01-04"]);
  });
});
