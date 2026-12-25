import { describe, expect, it } from "vitest";
import {
  type ExprContext,
  type Rule,
  build,
  describe as say,
  isComplete,
  parse,
  refsIn,
  renameOption,
} from "./expr";
import { type FlowDef, addNode } from "./flow-model";
import { exitsOf, humanize, problemsOf, summaryOf, titlesOf } from "./flow-text";
import { NO_LOOKUPS, namesOf, pickable, resolveFacts } from "./flow-values";

// Every flow template that was ever shipped, straight from the migrations.
const files = import.meta.glob("../../../../../supabase/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const templates = Object.values(files).flatMap((sql) =>
  [...sql.matchAll(/\$tpl\$(\{"start".+?\})\$tpl\$/gs)].map((m) => JSON.parse(m[1]!) as FlowDef),
);
const budget = {
  op: "or",
  args: [
    { op: "gt", args: [{ var: "input.masraflar.total" }, { param: "E-03" }] },
    { op: "gt", args: [{ var: "input.masraflar.over" }, 0] },
    { op: "eq", args: [{ var: "vars.butce_asildi" }, true] },
  ],
};

const codes = (x: unknown) =>
  [...JSON.stringify(x).matchAll(/"param": ?"([^"]+)"/g)].map((m) => m[1]!);
const rulesFor = (d: unknown): Rule[] =>
  codes(d).map((code) => ({
    code,
    label: "Yönetmelik sınırı",
    type: "number",
    unit: "gün",
    options: null,
    option_labels: null,
    value: 90,
    sentence: null,
  }));
const conditions = (d: FlowDef): unknown[] =>
  Object.values(d.nodes).flatMap((n) => [
    ...((n.checks as { ok: unknown }[]) ?? []).map((c) => c.ok),
    ...((n.branches as { when: unknown }[]) ?? []).map((b) => b.when),
    ...(n.half ? [n.half] : []),
    ...(n.group ? [n.group] : []),
  ]);
/** Codes, paths, raw keys or JSON that must never be shown. */
const LEAK =
  /[{}[\]]|\b[A-Z]-\d\d\b|\b(vars|input|secret|fact)\.|_|undefined|null|silinmiş|Bilinmeyen/;

describe("flow in words", () => {
  it("says an approval time that comes from the policy", () => {
    const node = { type: "approval", approvers: [], sla: { hours: { param: "P-13" } } } as never;
    const ctx = { ...namesOf({ start: "a", nodes: {} }, []), rules: rulesFor({ param: "P-13" }) };
    expect(summaryOf(node, ctx, NO_LOOKUPS)).toBe("90 iş saati içinde");
    expect(summaryOf(node, namesOf({ start: "a", nodes: {} }, []), NO_LOOKUPS)).toBe(
      "Süre yönetmelikten gelir",
    );
  });

  it("has the shipped templates to test with", () => expect(templates.length).toBeGreaterThan(6));

  it("edits every template condition and saves it unchanged", () => {
    for (const x of [...templates.flatMap(conditions), budget]) {
      const c = parse(x);
      expect(c, JSON.stringify(x)).not.toBeNull();
      expect(isComplete(c!)).toBe(true);
      expect(build(c!)).toEqual(x);
    }
  });

  it("never shows a code, a path or JSON", () => {
    for (const d of templates) {
      const ctx = namesOf(d, rulesFor(d));
      const titles = titlesOf(d, NO_LOOKUPS);
      const shown = [
        ...conditions(d).map((x) => say(x, ctx)),
        ...ctx.values.map((v) => v.label),
        ...Object.values(titles),
        ...Object.values(d.nodes).flatMap((n) => [
          summaryOf(n, ctx, NO_LOOKUPS),
          ...exitsOf(n, ctx).map((p) => p.detail ?? p.label),
        ]),
        ...pickable(d, "kural", ctx, NO_LOOKUPS).map((v) => v.label),
      ];
      for (const s of shown) expect(s).not.toMatch(LEAK);
      expect(problemsOf(d, ctx, titles)).toEqual([]);
    }
  });

  const tpl = templates.find((d) => JSON.stringify(d).includes("net_maas"))!;
  const contract: Rule = {
    code: "P-01",
    label: "Kapsamdaki sözleşme türleri",
    type: "multi_choice",
    unit: null,
    options: ["indefinite", "fixed_term"],
    option_labels: { indefinite: "Belirsiz süreli", fixed_term: "Belirli süreli" },
    value: ["indefinite", "fixed_term"],
    sentence: null,
  };
  const names: ExprContext = namesOf(tpl, [contract]);
  it("says a rule the way a person would", () => {
    expect(say({ op: "in", args: [{ var: "vars.sozlesme" }, { param: "P-01" }] }, names)).toBe(
      "Sözleşme türü şunlardan biri: Belirsiz süreli, Belirli süreli (yönetmelik)",
    );
    expect(say({ op: "gte", args: [{ var: "vars.calisilan_gun" }, 90] }, names)).toBe(
      "İşe giriş tarihi üzerinden geçen gün en az 90",
    );
    expect(say({ op: "lte", args: [{ var: "input.tutar" }, 5000] }, names)).toBe(
      "Avans tutarı en çok 5.000 TL",
    );
  });

  it("keeps what it cannot edit as a sentence", () => {
    const x = {
      op: "or",
      args: [
        { op: "and", args: [{ var: "vars.oran" }, true] },
        { op: "not", args: [budget] },
      ],
    };
    expect(parse(x)).toBeNull();
    expect(say(x, names)).not.toMatch(/[{}]/);
  });

  it("collects a fact before the step that needs it, once", () => {
    const start: FlowDef = {
      start: "r",
      nodes: {
        r: { type: "rules", checks: [], pass: "e", reject: "e" },
        e: { type: "end", outcome: "approved" },
      },
    };
    const a = resolveFacts(start, "r", {
      op: "eq",
      args: [{ var: "fact:employee.contract_type" }, "intern"],
    });
    expect(a.def.start).toBe("read_1");
    expect(a.def.nodes.read_1).toMatchObject({
      source: "employee",
      next: "r",
      fields: { contract_type: "contract_type" },
    });
    expect(a.expr).toEqual({ op: "eq", args: [{ var: "vars.contract_type" }, "intern"] });
    const b = resolveFacts(a.def, "r", {
      op: "is_null",
      args: [{ var: "fact:employee.hire_date" }],
    });
    expect(Object.keys(b.def.nodes)).toEqual(Object.keys(a.def.nodes));
    expect(resolveFacts(b.def, "r", { var: "fact:employee.hire_date" }).def).toBe(b.def);
    const c = resolveFacts(b.def, "r", { op: "lt", args: [{ var: "fact:runs.count:365" }, 3] });
    expect(c.def.nodes.read_2).toMatchObject({
      source: "runs",
      outcome: "approved",
      since_days: 365,
    });
  });

  it("reads the salary again after the flow has waited", () => {
    const d: FlowDef = {
      start: "s",
      nodes: {
        s: { type: "read", source: "salary", fields: { net: "net" }, next: "a" },
        a: { type: "approval", approvers: [{ kind: "manager" }], approved: "c", rejected: "e" },
        c: { type: "condition", branches: [], else: "e" },
        e: { type: "end", outcome: "approved" },
      },
    };
    const r = resolveFacts(d, "c", { op: "gt", args: [{ var: "fact:salary.net" }, 1] });
    expect(refsIn(r.expr)).toEqual(new Set(["secret.net_2"]));
    expect(r.def.nodes.a!.approved).toBe("read_1");
  });

  it("says so when a step added later cuts the salary off from the rule that needs it", () => {
    const d: FlowDef = {
      start: "s",
      nodes: {
        s: { type: "read", source: "salary", fields: { net: "net" }, next: "c" },
        c: {
          type: "condition",
          branches: [{ when: { op: "gt", args: [{ var: "secret.net" }, 1] }, next: "e" }],
          else: "e",
        },
        e: { type: "end", outcome: "approved" },
      },
    };
    const problems = (x: FlowDef) => problemsOf(x, namesOf(x, []), titlesOf(x, NO_LOOKUPS));
    expect(problems(d)).toEqual([]);
    expect(problems(addNode(d, "approval", "s").def).some((p) => p.at === "c")).toBe(true);
    expect(problems({ ...d, start: "c" }).some((p) => p.at === "c")).toBe(true);
  });

  it("asks a new message step for its words and names who gets it", () => {
    const { def, id } = addNode(
      {
        start: "s",
        nodes: {
          s: { type: "wait", seconds: 3600, next: "e" },
          e: { type: "end", outcome: "approved" },
        },
      },
      "notify",
      "s",
    );
    const at = (x: FlowDef) =>
      problemsOf(x, namesOf(x, []), titlesOf(x, NO_LOOKUPS)).map((p) => p.at);
    expect(at(def)).toEqual([id]);
    const put = (patch: object): FlowDef => ({
      ...def,
      nodes: { ...def.nodes, [id]: { ...def.nodes[id]!, ...patch } },
    });
    const ready = put({ title: "Ödeme cuma günü" });
    expect(at(ready)).toEqual([]);
    expect(summaryOf(ready.nodes[id]!, namesOf(ready, []), NO_LOOKUPS)).toBe("Kime: Talep eden");
    expect(at(put({ title: "Bilgi", recipients: [{ kind: "role" }] }))).toEqual([id]);
  });

  it("flags a value that is not there yet, a missing link and an empty step", () => {
    const d: FlowDef = {
      start: "c",
      nodes: {
        c: { type: "condition", branches: [{ when: { var: "vars.x" }, next: "e" }] },
        e: { type: "end", outcome: "approved" },
        r: { type: "rules", checks: [], pass: "e", reject: "e" },
      },
    };
    expect(problemsOf(d, namesOf(d, []), titlesOf(d, NO_LOOKUPS)).map((p) => p.at)).toEqual([
      "c",
      "c",
      "r",
    ]);
  });

  it("follows a renamed option and names steps in database messages", () => {
    const x = { op: "in", args: [{ var: "input.sure" }, ["Tam gün", "Yarım gün"]] };
    expect(renameOption({ a: x }, "input.sure", "Yarım gün", "Yarım")).toEqual({
      a: { op: "in", args: [{ var: "input.sure" }, ["Tam gün", "Yarım"]] },
    });
    expect(humanize('"oku" düğümünden sonra gelecek düğüm yok', { oku: "Maaş bilgisi" })).toBe(
      '"Maaş bilgisi" adımından sonra gelecek adım yok',
    );
  });
});
