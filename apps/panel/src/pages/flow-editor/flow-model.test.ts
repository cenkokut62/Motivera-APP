import { describe, expect, it } from "vitest";
import {
  type FlowDef,
  STARTER,
  addNode,
  dominates,
  layout,
  linksOf,
  portsOf,
  removeNode,
  setLink,
  unreachable,
  withTrigger,
  takenLines,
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
    const { def, id } = addNode({ start: null, nodes: {} }, "end", null);
    expect(def.start).toBe(id);
    const cut = removeNode(base, "no");
    expect(cut.nodes.no).toBeUndefined();
    expect(cut.nodes.r!.reject).toBeUndefined();
    expect(cut.nodes.c!.else).toBeUndefined();
    // What followed the removed step takes its place.
    expect(removeNode(base, "r").start).toBe("a");
    expect(removeNode(base, "a").nodes.r!.pass).toBe("yes");
  });

  it("adds a step connected: after the picked one, checks first, approvals last", () => {
    const after = addNode(base, "approval", "a");
    expect(after.def.nodes.a!.approved).toBe(after.id);
    expect(after.def.nodes[after.id]).toMatchObject({ approved: "yes", rejected: "no" });
    const check = addNode(STARTER, "rules", null);
    expect(check.def.start).toBe(check.id);
    expect(check.def.nodes[check.id]).toMatchObject({ pass: "approval_1", reject: "end_2" });
    const wait = addNode(STARTER, "wait", null);
    expect(wait.def.nodes.approval_1!.approved).toBe(wait.id);
    expect(unreachable(wait.def)).toEqual([]);
    expect(addNode(STARTER, "end", null).def.nodes.approval_1).toEqual(STARTER.nodes.approval_1);
  });

  it("knows which steps every path passes", () => {
    expect(dominates(base, "r", "yes")).toBe(true);
    expect(dominates(base, "a", "yes")).toBe(true);
    expect(dominates(base, "a", "no")).toBe(false);
  });

  it("finds nodes the start cannot reach and lays them out", () => {
    expect(unreachable(base)).toEqual(["c", "lonely"]);
    const pos = layout(base);
    expect(pos.r!.y).toBe(0);
    // Each step sits below what leads to it; the rejected end keeps to the right.
    expect(pos.a!.y).toBeGreaterThan(pos.r!.y);
    expect(pos.yes!.y).toBeGreaterThan(pos.a!.y);
    expect(pos.no!.x).toBeGreaterThan(pos.yes!.x);
    expect(Object.keys(pos)).toHaveLength(6);
  });
});

describe("withTrigger", () => {
  it("drops the request form for flows nobody requests, and the setting for requests", () => {
    const def = { ...STARTER, form: { fields: [] } };
    const dated = withTrigger(def, "date");
    expect(dated.form).toBeUndefined();
    expect(dated.trigger).toEqual({ kind: "date", field: "contract_end_date", offset_days: -30 });
    expect(withTrigger(dated, "form").trigger).toBeUndefined();
  });
});

describe("addNode: questions", () => {
  it("gives every ask step its own answer key", () => {
    const one = addNode(STARTER, "ask", null);
    const two = addNode(one.def, "ask", null);
    const key = (id: string) => (two.def.nodes[id]!.fields as { key: string }[])[0]!.key;
    expect(key(one.id)).not.toBe(key(two.id));
  });
});

describe("takenLines", () => {
  const def: FlowDef = {
    start: "kural",
    nodes: {
      kural: { type: "rules", checks: [], pass: "onay", reject: "ret", exception: "onay" },
      onay: { type: "approval", approved: "tamam", rejected: "ret" },
      tamam: { type: "end", outcome: "approved" },
      ret: { type: "end", outcome: "rejected" },
    },
  };
  it("marks only the way out the run took", () => {
    const steps = [
      { node: "kural", output: { violations: [] } },
      { node: "onay" },
      { node: "onay" },
      { node: "tamam" },
    ];
    expect([...takenLines(def, steps)]).toEqual(["kural:pass", "onay:approved"]);
  });
  it("marks none when it cannot tell", () => {
    expect([...takenLines(def, [{ node: "kural" }, { node: "onay" }])]).toEqual([]);
  });
});
