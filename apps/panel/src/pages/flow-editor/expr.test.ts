import { describe, expect, it } from "vitest";
import { build, parse } from "./expr";

describe("expression field", () => {
  it("round-trips values and comparisons", () => {
    for (const e of [
      5,
      "Seyahat",
      true,
      { var: "input.tutar" },
      { var: "vars.oran" },
      { param: "P-09" },
      { op: "gte", args: [{ var: "input.tutar" }, { param: "P-09" }] },
    ])
      expect(build(parse(e)!)).toEqual(e);
  });
  it("hands anything more complex to the JSON editor", () => {
    expect(parse({ op: "and", args: [true, false] })).toBeNull();
    expect(parse({ op: "gt", args: [{ op: "add", args: [1, 2] }, 3] })).toBeNull();
    expect(parse(null)).toBeNull();
  });
});
