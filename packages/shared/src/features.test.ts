import { describe, expect, it } from "vitest";
import {
  FEATURE_KEYS,
  PACKAGE_MODULES,
  templateFeature,
  withNeeds,
  withoutFeatures,
} from "./features";
import {
  discountOf,
  parseTl,
  periodTotal,
  planFromRecord,
  planSchema,
  tlText,
  yearlyFrom,
} from "./plans";

describe("package features", () => {
  it("every feature is in exactly one module", () => {
    expect(PACKAGE_MODULES.flatMap((m) => m.features).sort()).toEqual([...FEATURE_KEYS].sort());
  });

  it("adds what a feature needs and removes what stands on it", () => {
    expect(withNeeds(["leave"])).toEqual(["flows", "leave"]);
    expect(withoutFeatures(["flows", "leave", "expense", "chat"], ["flows"])).toEqual(["chat"]);
  });

  it("knows the module of a template", () => {
    expect(["advance", "excuse_leave", "other", null].map(templateFeature)).toEqual([
      "advance",
      "leave",
      "flows",
      "flows",
    ]);
  });
});

describe("package prices", () => {
  it("goes from discount to yearly price and back", () => {
    expect(yearlyFrom(8900, 20)).toBe(85440);
    expect(discountOf(8900, 85440)).toBe(20);
    expect(discountOf(100, 1500)).toBe(-25);
    expect(discountOf(0, 100)).toBe(0);
  });

  it("reads Turkish amounts and writes them back", () => {
    expect(parseTl("89,90")).toBe(8990);
    expect(parseTl("1.250")).toBe(125000);
    expect(parseTl("")).toBeNaN();
    expect(parseTl("on lira")).toBeNaN();
    expect(parseTl(tlText(1234567))).toBe(1234567);
  });

  it("bills at least the smallest headcount", () => {
    expect(periodTotal(100, 3, 10)).toBe(1000);
    expect(periodTotal(100, 12, 10)).toBe(1200);
  });

  it("reads a row from before the migration as a full package", () => {
    const old = planFromRecord({
      id: "p",
      name: "Profesyonel",
      description: null,
      monthly_price: 100,
      yearly_price: 1000,
      min_seats: 1,
      storage_gb: null,
      sms_per_month: null,
      flow_limit: null,
      is_active: true,
    });
    expect(old.features).toEqual(FEATURE_KEYS);
    expect(planSchema.safeParse(old).success).toBe(true);
  });
});
