import { expect, it, vi } from "vitest";
import de from "../../locales/de";

// Loaded before the editor modules, as main.tsx does, so module-level labels come out German.
const { inTurkish, loadCatalog } = await import("@motivera/ui/i18n");
loadCatalog("de", de);

const { newField, nextOption } = await import("./form-model");
const { sayCondition } = await import("./expr");
const { NO_LOOKUPS, namesOf, pickable } = await import("./flow-values");
const { STARTER } = await import("./flow-model");

const def = {
  ...STARTER,
  form: { fields: [newField("money", []), newField("date_range", ["tutar"])] },
  // Reads the flow already has, so their facts must match the offered ones by name.
  nodes: {
    ...STARTER.nodes,
    read_1: {
      type: "read" as const,
      source: "discipline",
      since_months: 12,
      fields: { count: "count" },
      next: "read_2",
    },
    read_2: {
      type: "read" as const,
      source: "runs",
      since_days: 365,
      outcome: "approved",
      fields: { count_2: "count" },
      next: "approval_1",
    },
  },
  start: "read_1",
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
            a: { kind: "one", a: { kind: "ref", ref: "vars.count" } },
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

// A saved sentence names options by their Turkish word, looked up from the shown one.
it.each(["en", "de", "fr", "es"] as const)(
  "gives each option its own Turkish word back (%s)",
  async (lang) => {
    const catalog = (await import(`../../locales/${lang}.ts`)).default;
    const options = async (load: Parameters<typeof loadCatalog>) => {
      vi.resetModules();
      const i18n = await import("@motivera/ui/i18n");
      i18n.loadCatalog(...load);
      const { READ_FIELDS } = await import("./flow-values");
      return i18n.inTurkish(() =>
        Object.values(READ_FIELDS.employee!).map((f) => f.options?.map(([, v]) => i18n.asShown(v))),
      );
    };
    expect(await options([lang, catalog])).toEqual(await options(["tr", {}]));
  },
);
