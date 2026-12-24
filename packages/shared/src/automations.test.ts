import { describe, expect, it } from "vitest";
import {
  AUTOMATION_PRESETS,
  type AutomationRule,
  automationSchema,
  describeAutomation,
  describeResults,
} from "./automations";

const names = {
  plans: [{ id: "p1", name: "Profesyonel" }],
  staff: [{ id: "s1", name: "Deniz Kaya" }],
  roles: [{ id: "r1", name: "Satış" }],
};
const rule: AutomationRule = {
  name: "Deneme",
  event: "trial_ending",
  threshold: 5,
  conditions: { plans: ["none", "p1"], sectors: ["textile"], owner: "some" },
  actions: {
    assign: "s1",
    task: { title: "Ara", days: 0, to: "gone" },
    email: { owner: true, roles: ["r1"] },
  },
};

describe("automations", () => {
  it("says the rule in plain words", () => {
    expect(describeAutomation(rule, names)).toEqual({
      when: "Denemenin bitmesine 5 günden az kaldı",
      who: "paketi olmayan veya Profesyonel, sektörü Tekstil ve hazır giyim, sorumlusu olan",
      what: [
        "Deniz Kaya sorumlu olsun",
        '"Ara" görevini aç (aynı gün, ekipten ayrılmış kişi)',
        "e-posta gönder (firma sorumlusu ve Satış)",
      ],
    });
    expect(describeAutomation({ ...rule, conditions: {} }, names).who).toBe("bütün firmalar");
  });

  it("accepts every ready-made rule", () => {
    for (const { rule: r } of Object.values(AUTOMATION_PRESETS))
      expect(automationSchema.safeParse(r).success, r.name).toBe(true);
  });

  it("refuses what the database would refuse", () => {
    const bad = (r: Partial<AutomationRule>) =>
      automationSchema.safeParse({ ...rule, ...r }).error?.issues.map((i) => i.path.join("."));
    expect(bad({ threshold: 31 })).toEqual(["threshold"]);
    expect(bad({ threshold: null })).toEqual(["threshold"]);
    expect(bad({ event: "at_risk" })).toEqual(["threshold"]);
    expect(bad({ actions: {} })).toEqual(["actions"]);
    expect(bad({ actions: { email: { owner: false, roles: [] } } })).toEqual(["actions.email"]);
    expect(bad({ conditions: { tags: [] } })).toEqual(["conditions.tags"]);
  });

  it("says what came of a run", () => {
    expect(describeResults({ email: 2, tag: "full", assign: "kept" })).toEqual([
      "sorumlusu zaten vardı",
      "10 etiket dolu, eklenemedi",
      "2 kişiye e-posta sıraya alındı",
    ]);
  });
});
