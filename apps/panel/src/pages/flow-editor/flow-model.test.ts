import { describe, expect, it } from "vitest";
import {
  type FlowDef,
  addNode,
  layout,
  linksOf,
  portsOf,
  removeNode,
  setLink,
  unreachable,
} from "./flow-model";

const base: FlowDef = {
  start: "r",
  nodes: {
    r: { type: "rules", checks: [], pass: "a", reject: "no" },
    a: { type: "approval", approvers: [], approved: "yes", rejected: "no" },
    c: { type: "condition", branches: [{ when: true, next: "yes" }], else: "no" },
    yes: { type: "end", outcome: "approved" },
    no: { type: "end", outcome: "rejected" },
    lonely: { type: "end", outcome: "completed" },
  },
};

describe("flow model", () => {
  it("lists links from every kind of port", () => {
    const links = linksOf(base).map((l) => `${l.from}.${l.port}>${l.to}`);
    expect(links).toEqual([
      "r.pass>a",
      "r.reject>no",
      "a.approved>yes",
      "a.rejected>no",
      "c.branch:0>yes",
      "c.else>no",
    ]);
  });

  it("gives a condition one port per branch plus else", () => {
    expect(portsOf(base.nodes.c!).map((p) => p.id)).toEqual(["branch:0", "else"]);
  });

  it("sets and clears a link without touching the original", () => {
    const next = setLink(base, "r", "exception", "a");
    expect(next.nodes.r!.exception).toBe("a");
    expect(base.nodes.r!.exception).toBeUndefined();
    expect(setLink(next, "r", "exception", null).nodes.r!).not.toHaveProperty("exception");
    expect(setLink(base, "c", "branch:0", "no").nodes.c!.branches).toEqual([
      { when: true, next: "no" },
    ]);
  });

  it("makes the first node the start and removes a node with the links to it", () => {
    const { def, id } = addNode({ start: null, nodes: {} }, "end", { x: 0, y: 0 });
    expect(def.start).toBe(id);
    const cut = removeNode(base, "no");
    expect(cut.nodes.no).toBeUndefined();
    expect(cut.nodes.r!.reject).toBeUndefined();
    expect(cut.nodes.c!.else).toBeUndefined();
    expect(removeNode(base, "r").start).toBeNull();
  });

  it("finds nodes the start cannot reach and lays them out", () => {
    expect(unreachable(base)).toEqual(["c", "lonely"]);
    const pos = layout(base);
    expect(pos.r).toEqual({ x: 0, y: 0 });
    expect(pos.a!.x).toBe(340);
    expect(Object.keys(pos)).toHaveLength(6);
  });
});
