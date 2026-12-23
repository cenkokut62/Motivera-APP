import { pageList, readTableState } from "@motivera/ui";
import { describe, expect, it } from "vitest";
import { type Key, SECTIONS, type Spec } from "./employee-form";
import { listFields, listSelect, listable } from "./employee-list-fields";

// Fields of PR 2.2a, as they will be added to the card.
const sensitive: Spec[] = [
  { key: "national_id" as Key, label: "TCKN", sensitive: true },
  { key: "iban" as Key, label: "IBAN", sensitive: true },
  { key: "salary" as Key, label: "Maaş", kind: "number", sensitive: true },
  { key: "blood_group" as Key, label: "Kan grubu", kind: "select", sensitive: true },
];
const withSensitive = [...SECTIONS, { title: "Hassas", fields: sensitive }];

describe("personnel list catalog", () => {
  it("never turns a sensitive field into a column, filter or loaded value", () => {
    const fields = listFields(true, withSensitive);
    const keys = fields.map((f) => f.key as string);
    for (const x of sensitive) {
      expect(listable(x)).toBe(false);
      expect(keys).not.toContain(x.key);
    }
    const select = listSelect(fields);
    for (const x of sensitive) {
      expect(select.employees.split(", ")).not.toContain(x.key);
      expect((select.personal ?? "").split(", ")).not.toContain(x.key);
    }
  });

  it("lists a new plain field with no list code", () => {
    const extra: Spec = { key: "shoe_size" as Key, label: "Ayakkabı numarası", kind: "number" };
    const fields = listFields(true, [...SECTIONS, { title: "Ek", fields: [extra] }]);
    expect(fields.find((f) => f.key === extra.key)).toMatchObject({ type: "number" });
  });

  it("offers and loads personal fields only with employees.personal.view", () => {
    const without = listFields(false);
    expect(without.some((f) => f.personal)).toBe(false);
    expect(listSelect(without).personal).toBeNull();
    expect(without.map((f) => f.key)).toContain("hire_date");

    const withPerm = listFields(true);
    expect(withPerm.find((f) => f.key === "birth_date")).toMatchObject({
      personal: true,
      type: "date",
    });
    expect(listSelect(withPerm).personal).toContain("birth_date");
  });

  it("maps card field kinds to filter types", () => {
    const byKey = new Map(listFields(true).map((f) => [f.key, f.type]));
    expect(byKey.get("contract_type")).toBe("select");
    expect(byKey.get("children_count")).toBe("number");
    expect(byKey.get("work_email")).toBe("text");
  });
});

describe("saved table state", () => {
  const ids = ["name", "hire_date", "city"];

  it("keeps known columns and sorts", () => {
    const raw = JSON.stringify({
      visibility: { hire_date: true, city: false },
      sorting: [{ id: "hire_date", desc: true }],
    });
    expect(readTableState(raw, ids)).toEqual({
      visibility: { hire_date: true, city: false },
      sorting: [{ id: "hire_date", desc: true }],
    });
  });

  it("drops removed columns and survives bad data", () => {
    const raw = JSON.stringify({
      visibility: { salary: true, city: "yes" },
      sorting: [{ id: "salary", desc: false }],
    });
    expect(readTableState(raw, ids)).toEqual({ visibility: {}, sorting: [] });
    expect(readTableState("{bozuk", ids)).toEqual({ visibility: {}, sorting: [] });
    expect(readTableState("null", ids)).toEqual({ visibility: {}, sorting: [] });
    expect(readTableState(null, ids)).toEqual({ visibility: {}, sorting: [] });
  });
});

describe("pageList", () => {
  it("keeps the ends and the neighbours, and never hides a single page behind a gap", () => {
    expect(pageList(0, 1)).toEqual([0]);
    expect(pageList(0, 3)).toEqual([0, 1, 2]);
    expect(pageList(0, 9)).toEqual([0, 1, "gap", 8]);
    expect(pageList(3, 9)).toEqual([0, 1, 2, 3, 4, "gap", 8]);
    expect(pageList(4, 9)).toEqual([0, "gap", 3, 4, 5, "gap", 8]);
    expect(pageList(8, 9)).toEqual([0, "gap", 7, 8]);
  });
});
