import { describe, expect, it } from "vitest";
import type { FlowDef } from "./flow-model";
import { placeholders } from "./flow-text";
import { dataKeys } from "./flow-values";

const def: FlowDef = {
  start: "a",
  form: {
    fields: [
      { key: "gun", label: "Gün", type: "number" },
      { key: "vekil", label: "Vekil", type: "person" },
    ],
  },
  nodes: {
    a: {
      type: "ask",
      fields: [
        { key: "adres", label: "Adres", type: "text" },
        { key: "x", label: "X", type: "number" },
      ],
      next: "b",
    },
    b: { type: "compute", assign: { x: 1 }, next: "e" },
    e: { type: "end", outcome: "approved" },
  },
};

describe("what a webhook or document may carry", () => {
  it("leaves out people pickers and answers a calculation also writes", () => {
    const keys = dataKeys(def).map(([k]) => k);
    expect(keys).toContain("form.gun");
    expect(keys).toContain("yanit.adres");
    expect(keys).not.toContain("form.vekil");
    expect(keys).not.toContain("yanit.x");
  });

  it("finds every placeholder, mistyped ones too", () => {
    expect(placeholders("{ad_soyad} {Unvan} {işe giriş}")).toEqual([
      "ad_soyad",
      "Unvan",
      "işe giriş",
    ]);
  });
});
