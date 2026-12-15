import { describe, expect, it } from "vitest";
import {
  type CardData,
  type Ctx,
  type Form,
  CARD_TABS,
  cardGroups,
  customSections,
  fieldValue,
  isPersonal,
  parseOptions,
  toForm,
} from "./employee-form";
import { listFields, listSelect } from "./employee-list-fields";
import type { CustomField, OrgData } from "./organization";

const field = (over: Partial<CustomField>): CustomField => ({
  id: "f-1",
  label: "Servis güzergâhı",
  kind: "text",
  options: null,
  personal: false,
  organization_id: null,
  department_id: null,
  listable: true,
  position: 0,
  ...over,
});
const fields = [
  field({ id: "route", kind: "select", options: ["Bornova", "Buca"] }),
  field({ id: "size", label: "Beden", kind: "multi", options: ["S", "M"], personal: true }),
  field({ id: "target", label: "Hedef", kind: "number", department_id: "d-sat" }),
  field({ id: "car", label: "Araç", kind: "boolean", listable: false }),
];
const org = {
  organizations: [{ id: "o", name: "Ege Lojistik" }],
  departments: [
    { id: "d-sat", name: "Satış", organization_id: "o" },
    { id: "d-ik", name: "İK", organization_id: "o" },
  ],
  positions: [
    { id: "p-sat", department_id: "d-sat" },
    { id: "p-ik", department_id: "d-ik" },
  ],
  customFields: fields,
} as unknown as OrgData;
const [section] = customSections(fields);
const spec = (id: string) => section!.fields.find((x) => x.key.endsWith(id))!;

describe("custom fields", () => {
  it("keys personal fields so they follow employees.personal.*", () => {
    expect(spec("size").key).toBe("cp.size");
    expect(isPersonal("cp.size")).toBe(true);
    expect(isPersonal("cw.route")).toBe(false);
  });

  it("shows a department field only on that department's cards", () => {
    const ctx = (position_id: string) =>
      ({ form: { position_id } as Form, data: { org }, isNew: false }) as unknown as Ctx;
    expect(spec("target").show!(ctx("p-sat"))).toBe(true);
    expect(spec("target").show!(ctx("p-ik"))).toBe(false);
    expect(spec("route").show!(ctx("p-ik"))).toBe(true);
  });

  it("reads values from the custom objects and types them back", () => {
    const form = toForm({
      employee: { id: "e", avatar_path: null, custom: { route: "Buca", car: true } as never },
      personal: { custom: { size: ["S", "M"] } as never },
      people: [],
      manager: null,
      org,
    } as CardData);
    expect(form["cw.route"]).toBe("Buca");
    expect(form["cp.size"]).toBe("S,M");
    expect(form["cw.target"]).toBe("");
    expect(fieldValue("cp.size", form["cp.size"], spec("size"))).toEqual(["S", "M"]);
    expect(fieldValue("cw.car", form["cw.car"], spec("car"))).toBe(true);
    expect(fieldValue("cw.target", "12,5", spec("target"))).toBe(12.5);
    expect(fieldValue("cw.target", "", spec("target"))).toBeNull();
  });

  it("gets its own card tab only when the tenant has fields", () => {
    expect(CARD_TABS.at(-1)!.id).toBe("ek");
    expect(cardGroups(() => true, customSections([])).some((g) => g.id === "ek")).toBe(false);
    expect(cardGroups(() => true, customSections(fields)).map((g) => g.id)).toEqual(["ek"]);
  });

  it("becomes a list column unless turned off, read from the custom column", () => {
    const keys = listFields(true, customSections(fields)).map((f) => f.key);
    expect(keys).toEqual(["cw.route", "cp.size", "cw.target"]);
    expect(listFields(false, customSections(fields)).map((f) => f.key)).not.toContain("cp.size");
    const select = listSelect(listFields(true, customSections(fields)));
    expect(select.employees).toContain("custom");
    expect(select.employees).not.toContain("cw.");
  });

  it("parses choices one per line or comma separated", () => {
    expect(parseOptions("Bornova\n Buca ,Bornova,\n\nKarşıyaka")).toEqual([
      "Bornova",
      "Buca",
      "Karşıyaka",
    ]);
  });
});
