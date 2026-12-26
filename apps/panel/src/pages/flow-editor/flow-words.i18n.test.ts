import { inTurkish, loadCatalog } from "@motivera/ui/i18n";
import { expect, it } from "vitest";
import de from "../../locales/de";

// Loaded before the editor modules, as main.tsx does, so module-level labels come out German.
loadCatalog("de", de);

const { newField, nextOption } = await import("./form-model");
const { sayCondition } = await import("./expr");
const { NO_LOOKUPS, namesOf, pickable } = await import("./flow-values");
const { STARTER } = await import("./flow-model");

const def = {
  ...STARTER,
  form: { fields: [newField("money", []), newField("date_range", ["tutar"])] },
};

it("keeps what gets saved Turkish when the panel is German", () => {
  expect(newField("money", []).label).toBe("Tutar");
  expect(newField("list", []).options).toEqual(["Birinci seçenek", "İkinci seçenek"]);
  expect(nextOption(["a"])).toBe("Seçenek 2");

  const say = () => {
    const names = namesOf(def, [], NO_LOOKUPS);
    const values = pickable(def, "approval_1", names, NO_LOOKUPS);
    return sayCondition(
      {
        only: null,
        join: "and",
        items: [
          {
            a: { kind: "one", a: { kind: "ref", ref: "fact:employee.contract_type" } },
            op: "in",
            b: { kind: "list", v: ["indefinite"] },
          },
          {
            a: { kind: "one", a: { kind: "ref", ref: "fact:discipline.count:12" } },
            op: "eq",
            b: { kind: "number", v: 0 },
          },
        ],
      },
      { ...names, values },
    );
  };
  expect(say()).toMatch(/Vertragsart/);
  expect(inTurkish(say)).toBe(
    "Sözleşme türü şunlardan biri: Belirsiz süreli ve Disiplin cezası sayısı (son 12 ay): 0",
  );
});

it("offers the same facts in both languages", () => {
  const refs = () =>
    pickable(def, "approval_1", namesOf(def, [], NO_LOOKUPS), NO_LOOKUPS).map((v) => v.ref);
  expect(refs()).toEqual(inTurkish(refs));
});
