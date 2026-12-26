import { describe, expect, it } from "vitest";
import { diffRules, diffText, plainMarkdown, versionChanges } from "./policy-diff";
import type { PolicyParameter } from "./policy-values";

const rule = (code: string, value: number, orgs: string[] = []) =>
  ({
    id: `${code}-${value}`,
    code,
    sentence: "En az {value}",
    value,
    overrides: orgs.map((organization_id) => ({ organization_id, value: 1 })),
  }) as unknown as PolicyParameter;

describe("diffRules", () => {
  it("matches by code and reports changed, added and removed", () => {
    const d = diffRules(
      [rule("A", 1), rule("B", 2), rule("C", 3, ["x", "y"])],
      [rule("A", 5), rule("C", 3, ["y", "x"]), rule("D", 4)],
    );
    expect([...d.changed.keys()]).toEqual(["A"]);
    expect([...d.added]).toEqual(["D"]);
    expect(d.removed.map((p) => p.code)).toEqual(["B"]);
  });
});

describe("diffText", () => {
  it("lists paragraphs that left and came in", () => {
    expect(diffText("a\n\nb", "b\n\nc")).toEqual({ removed: ["a"], added: ["c"] });
  });

  it("ignores the blank line the editor adds after a heading", () => {
    expect(diffText("## A\nb", "## A\n\nb")).toEqual({ removed: [], added: [] });
  });
});

describe("versionChanges", () => {
  const named = (code: string, value: number) => ({
    ...rule(code, value),
    label: code,
    type: "number" as const,
    unit: null,
  });

  it("writes one line per changed, added and removed rule", () => {
    const before = { params: [named("A", 1), named("B", 2)], body: "x" };
    const after = { params: [named("A", 5), named("C", 3)], body: "x" };
    expect(versionChanges(before, after, new Map())).toEqual([
      "A: 1 → 5",
      "Yeni kural: C",
      "Silinen kural: B",
    ]);
    expect(versionChanges(undefined, after, new Map())).toEqual(["İlk yayın"]);
  });
});

describe("plainMarkdown", () => {
  it("undoes what the editor escapes, but keeps a typed tag escaped", () => {
    expect(plainMarkdown("Ar-Ge &amp; İK  \n3 &lt; 5\n\n&nbsp;\n\n&lt;b")).toBe(
      "Ar-Ge & İK\n3 < 5\n\n&lt;b",
    );
  });
});
