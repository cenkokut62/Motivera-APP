import { build, parse } from "./expr";
import { describe, expect, it } from "vitest";
import { NO_LOOKUPS, facts, readFields, resolveFacts } from "./flow-values";

const size = {
  id: "60000000-0000-4000-a000-000000003001",
  label: "Beden",
  kind: "select",
  options: ["S", "M"],
};
const lookups = {
  ...NO_LOOKUPS,
  custom: [size, { id: "x", label: "Dil", kind: "multi", options: ["TR"] }],
};
const def = { start: "end", nodes: { end: { type: "end" as const, outcome: "approved" } } };

describe("the firm's own fields in conditions", () => {
  it("offers them by id, several-answer ones too", () => {
    expect(Object.keys(readFields(lookups).custom!)).toEqual([size.id, "x"]);
    expect(facts(def, lookups).find((f) => f.label === "Beden")?.ref).toBe(
      `fact:custom.${size.id}`,
    );
  });

  it("collects the value under a readable name", () => {
    const { def: next, expr } = resolveFacts(def, "end", { var: `fact:custom.${size.id}` });
    expect(expr).toEqual({ var: "vars.alan" });
    expect(Object.values(next.nodes).find((n) => n.type === "read")).toMatchObject({
      source: "custom",
      fields: { alan: size.id },
    });
  });
});

it("asks a multiple-choice field whether it holds a value", () => {
  const stored = { op: "in", args: ["B", { var: "vars.belgeler" }] };
  const condition = parse(stored)!;
  expect(condition.items[0]!.op).toBe("has");
  expect(build(condition)).toEqual(stored);
  const not = { op: "not", args: [stored] };
  expect(build(parse(not)!)).toEqual(not);
});
