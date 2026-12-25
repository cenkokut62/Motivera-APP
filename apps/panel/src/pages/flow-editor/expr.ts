// Flow expressions as people read them (doc §8.4). The stored shapes stay the engine's (private.flow_eval);
// this turns them into editable conditions and Turkish sentences. Nothing here ever shows a code or JSON.
import { type PolicyParameter, formatValue } from "../policy-values";

export type ValueKind = "text" | "number" | "money" | "date" | "choice" | "multi" | "bool";

/** Something a rule can look at, by its human name. */
export interface FlowValue {
  /** Path the engine reads ("input.tutar", "vars.x", "secret.y") or "fact:…" for one not collected yet. */
  ref: string;
  label: string;
  kind: ValueKind;
  options?: [string, string][];
  unit?: string;
  group: string;
}

export type Rule = Pick<
  PolicyParameter,
  "code" | "label" | "type" | "unit" | "options" | "option_labels" | "value" | "sentence"
>;

export interface ExprContext {
  values: FlowValue[];
  rules: Rule[];
  roles?: ReadonlyMap<string, string>;
}

export type Atom =
  | { kind: "ref"; ref: string }
  | { kind: "param"; code: string }
  | { kind: "number"; v: number | null }
  | { kind: "text"; v: string }
  | { kind: "bool"; v: boolean }
  | { kind: "list"; v: string[] }
  | { kind: "today" }
  /** A nested calculation: kept as it is, shown as a sentence. */
  | { kind: "raw"; v: unknown };

export type MathOp = "add" | "sub" | "mul" | "div";
export type Calc =
  | { kind: "one"; a: Atom }
  | { kind: "days"; a: Atom; b: Atom }
  | { kind: "ratio"; a: Atom; b: Atom; digits: number | null }
  | { kind: "math"; op: MathOp; a: Atom; b: Atom };

type BinOp = "eq" | "ne" | "gt" | "gte" | "lt" | "lte";
export type CondOp = BinOp | "in" | "notin" | "has" | "hasnot" | "empty" | "filled" | "yes" | "no";
export interface Cond {
  /** null: nothing picked yet. */
  a: Calc | null;
  op: CondOp;
  b?: Atom;
}
export interface Condition {
  /** The check runs only in this case; otherwise it counts as met. */
  only: Cond | null;
  join: "and" | "or";
  items: Cond[];
}

export const UNARY: readonly CondOp[] = ["empty", "filled", "yes", "no"];
const BIN: readonly string[] = ["eq", "ne", "gt", "gte", "lt", "lte"];
const MATH: readonly string[] = ["add", "sub", "mul", "div"];

type Op = { op: string; args: unknown[] };
const asOp = (x: unknown): Op | null =>
  x && typeof x === "object" && typeof (x as Op).op === "string"
    ? { op: (x as Op).op, args: Array.isArray((x as Op).args) ? (x as Op).args : [] }
    : null;

/* ---------- parse ---------- */

export function parseAtom(x: unknown): Atom {
  if (typeof x === "number") return { kind: "number", v: x };
  if (typeof x === "boolean") return { kind: "bool", v: x };
  if (typeof x === "string") return { kind: "text", v: x };
  if (Array.isArray(x) && x.every((v) => typeof v === "string")) return { kind: "list", v: x };
  const o = x as { var?: unknown; param?: unknown } | null;
  if (typeof o?.var === "string") return { kind: "ref", ref: o.var };
  if (typeof o?.param === "string") return { kind: "param", code: o.param };
  if (asOp(x)?.op === "today") return { kind: "today" };
  return { kind: "raw", v: x };
}

/** (a * 100) / b, optionally rounded: "a is this many percent of b". */
function parseRatio(x: unknown): { a: Atom; b: Atom } | null {
  const div = asOp(x);
  if (div?.op !== "div" || div.args.length !== 2) return null;
  const mul = asOp(div.args[0]);
  if (mul?.op !== "mul" || mul.args.length !== 2 || mul.args[1] !== 100) return null;
  return { a: parseAtom(mul.args[0]), b: parseAtom(div.args[1]) };
}

export function parseCalc(x: unknown): Calc {
  const o = asOp(x);
  if (o?.args.length === 2) {
    if (o.op === "days_between")
      return { kind: "days", a: parseAtom(o.args[0]), b: parseAtom(o.args[1]) };
    if (o.op === "round" && typeof o.args[1] === "number") {
      const r = parseRatio(o.args[0]);
      if (r) return { kind: "ratio", ...r, digits: o.args[1] };
    }
    const r = parseRatio(x);
    if (r) return { kind: "ratio", ...r, digits: null };
    if (MATH.includes(o.op))
      return {
        kind: "math",
        op: o.op as MathOp,
        a: parseAtom(o.args[0]),
        b: parseAtom(o.args[1]),
      };
  }
  return { kind: "one", a: parseAtom(x) };
}

const FLIP: Partial<Record<CondOp, CondOp>> = {
  in: "notin",
  has: "hasnot",
  empty: "filled",
  yes: "no",
};

function parseCond(x: unknown): Cond | null {
  if (x === true) return { a: null, op: "eq" };
  const o = asOp(x);
  if (!o) {
    const a = parseAtom(x);
    return a.kind === "ref" || a.kind === "param" ? { a: { kind: "one", a }, op: "yes" } : null;
  }
  if (BIN.includes(o.op) && o.args.length === 2)
    return { a: parseCalc(o.args[0]), op: o.op as BinOp, b: parseAtom(o.args[1]) };
  // "The list holds X": the engine's `in` with the list as the value read.
  if (o.op === "in" && o.args.length === 2 && typeof o.args[0] === "string") {
    const list = parseAtom(o.args[1]);
    if (list.kind === "ref")
      return { a: { kind: "one", a: list }, op: "has", b: parseAtom(o.args[0]) };
  }
  if (o.op === "in" && o.args.length === 2)
    return { a: parseCalc(o.args[0]), op: "in", b: parseAtom(o.args[1]) };
  if (o.op === "is_null" && o.args.length === 1) return { a: parseCalc(o.args[0]), op: "empty" };
  if (o.op === "not" && o.args.length === 1) {
    const c = parseCond(o.args[0]);
    const op = c?.a && FLIP[c.op];
    return op ? { ...c, op } : null;
  }
  return null;
}

/** An expression as an editable condition, or null when it is built in a way the editor does not offer. */
export function parse(x: unknown): Condition | null {
  const o = asOp(x);
  if (o?.op === "or" && o.args.length === 2) {
    const guard = asOp(o.args[0]);
    // "Not in this case, or …": the check matters only in that case.
    if (guard?.op === "not" && guard.args.length === 1) {
      const only = parseCond(guard.args[0]);
      const rest = parse(o.args[1]);
      if (only?.a && rest && !rest.only) return { ...rest, only };
    }
  }
  if ((o?.op === "or" || o?.op === "and") && o.args.length > 1) {
    const items = o.args.map(parseCond);
    return items.every((c) => c?.a) ? { only: null, join: o.op, items: items as Cond[] } : null;
  }
  const one = parseCond(x);
  return one && { only: null, join: "and", items: [one] };
}

/* ---------- build ---------- */

export function buildAtom(a: Atom): unknown {
  switch (a.kind) {
    case "ref":
      return { var: a.ref };
    case "param":
      return { param: a.code };
    case "today":
      return { op: "today" };
    default:
      return a.v;
  }
}

export function buildCalc(c: Calc): unknown {
  const a = buildAtom(c.a);
  if (c.kind === "one") return a;
  const b = buildAtom(c.b);
  if (c.kind === "days") return { op: "days_between", args: [a, b] };
  if (c.kind === "math") return { op: c.op, args: [a, b] };
  const ratio = { op: "div", args: [{ op: "mul", args: [a, 100] }, b] };
  return c.digits === null ? ratio : { op: "round", args: [ratio, c.digits] };
}

const not = (x: unknown) => ({ op: "not", args: [x] });

function buildCond(c: Cond): unknown {
  if (!c.a) return true;
  const a = buildCalc(c.a);
  switch (c.op) {
    case "yes":
      return a;
    case "no":
      return not(a);
    case "empty":
      return { op: "is_null", args: [a] };
    case "filled":
      return not({ op: "is_null", args: [a] });
    case "notin":
      return not({ op: "in", args: [a, buildAtom(c.b!)] });
    case "has":
      return { op: "in", args: [buildAtom(c.b!), a] };
    case "hasnot":
      return not({ op: "in", args: [buildAtom(c.b!), a] });
    default:
      return { op: c.op, args: [a, buildAtom(c.b!)] };
  }
}

export function build(c: Condition): unknown {
  const body =
    c.items.length === 1 ? buildCond(c.items[0]!) : { op: c.join, args: c.items.map(buildCond) };
  return c.only ? { op: "or", args: [not(buildCond(c.only)), body] } : body;
}

/* ---------- is everything filled in? ---------- */

function atomDone(a: Atom | undefined): boolean {
  if (!a) return false;
  switch (a.kind) {
    case "ref":
      return a.ref !== "";
    case "param":
      return a.code !== "";
    case "number":
      return a.v !== null && Number.isFinite(a.v);
    case "text":
      return a.v.trim() !== "";
    case "list":
      return a.v.length > 0;
    default:
      return true;
  }
}
export const calcDone = (c: Calc): boolean => atomDone(c.a) && (c.kind === "one" || atomDone(c.b));
const condDone = (c: Cond) => !!c.a && calcDone(c.a) && (UNARY.includes(c.op) || atomDone(c.b));
export const isComplete = (c: Condition): boolean =>
  c.items.length > 0 && c.items.every(condDone) && (!c.only || condDone(c.only));

/* ---------- names ---------- */

const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 });
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DATE_PARTS: Record<string, string> = { from: "başlangıç", to: "bitiş" };

export function findValue(ref: string, ctx: ExprContext): FlowValue | undefined {
  const v = ctx.values.find((x) => x.ref === ref);
  if (v) return v;
  const [, base, part] = /^(.+)\.(from|to)$/.exec(ref) ?? [];
  const whole = base && ctx.values.find((x) => x.ref === base);
  return whole
    ? { ...whole, ref, kind: "date", label: `${whole.label} (${DATE_PARTS[part!]})` }
    : undefined;
}
export const findRule = (code: string, ctx: ExprContext) => ctx.rules.find((r) => r.code === code);
export const ruleValue = (r: Rule, ctx: ExprContext) => formatValue(r, r.value, ctx.roles);

/** What kind of thing a calculation gives; decides which comparisons and inputs make sense. */
export function calcKind(c: Calc | null, ctx: ExprContext): ValueKind {
  if (!c) return "text";
  if (c.kind !== "one") return "number";
  if (c.a.kind === "ref") return findValue(c.a.ref, ctx)?.kind ?? "text";
  if (c.a.kind === "param") {
    const t = findRule(c.a.code, ctx)?.type;
    return t === "boolean" ? "bool" : t === "number" ? "number" : "choice";
  }
  if (c.a.kind === "bool") return "bool";
  return c.a.kind === "text" ? "text" : c.a.kind === "today" ? "date" : "number";
}
export function calcValue(c: Calc | null, ctx: ExprContext): FlowValue | undefined {
  return c?.kind === "one" && c.a.kind === "ref" ? findValue(c.a.ref, ctx) : undefined;
}

/** A policy value inside a sentence: "%50 (yönetmelik)"; as the subject it goes by its name. */
function sayAtom(a: Atom, ctx: ExprContext, of?: FlowValue, subject = false): string {
  switch (a.kind) {
    case "ref":
      return findValue(a.ref, ctx)?.label ?? "silinmiş bilgi";
    case "param": {
      const r = findRule(a.code, ctx);
      if (!r) return "yönetmelikteki değer";
      return subject ? `"${r.label}" kuralı` : `${ruleValue(r, ctx)} (yönetmelik)`;
    }
    case "today":
      return "bugün";
    case "bool":
      return a.v ? "evet" : "hayır";
    case "number": {
      const n = a.v === null ? "…" : num.format(a.v);
      return of?.kind === "money" ? `${n} TL` : of?.unit ? `${n} ${of.unit}` : n;
    }
    case "text":
      return of?.options?.find(([k]) => k === a.v)?.[1] ?? (sayDate(a.v) || "…");
    case "list":
      return a.v.map((v) => of?.options?.find(([k]) => k === v)?.[1] ?? v).join(", ") || "…";
    case "raw":
      return describe(a.v, ctx);
  }
}
const sayDate = (v: string) => (ISO.test(v) ? v.split("-").reverse().join(".") : v);

const SIGN: Record<MathOp, string> = { add: "+", sub: "−", mul: "×", div: "÷" };

export function sayCalc(c: Calc, ctx: ExprContext): string {
  const a = sayAtom(c.a, ctx, undefined, true);
  if (c.kind === "one") return a;
  if (c.kind === "days") {
    if (c.b.kind === "today") return `${a} üzerinden geçen gün`;
    if (c.a.kind === "today") return `${sayAtom(c.b, ctx)} için kalan gün`;
    return `${a} ile ${sayAtom(c.b, ctx)} arasındaki gün`;
  }
  if (c.kind === "ratio") return `${a} / ${sayAtom(c.b, ctx)} oranı (%)`;
  const wrap = (x: Atom, s: string) => (x.kind === "raw" ? `(${s})` : s);
  // Policy values in a sum read as their value, not their name.
  return `${wrap(c.a, sayAtom(c.a, ctx))} ${SIGN[c.op]} ${wrap(c.b, sayAtom(c.b, ctx))}`;
}

/** Comparison names per kind of value, in the order they are offered. */
export function opsFor(kind: ValueKind): [CondOp, string][] {
  switch (kind) {
    case "bool":
      return [
        ["yes", "evet"],
        ["no", "hayır"],
      ];
    case "choice":
      return [
        ["in", "şunlardan biri"],
        ["notin", "şunlardan biri değil"],
        ["eq", "şu"],
        ["ne", "şundan farklı"],
        ["filled", "dolu"],
        ["empty", "boş"],
      ];
    case "multi":
      return [
        ["has", "şunu içeriyor"],
        ["hasnot", "şunu içermiyor"],
        ["filled", "dolu"],
        ["empty", "boş"],
      ];
    case "date":
      return [
        ["gte", "şu tarihte ya da sonra"],
        ["lte", "şu tarihte ya da önce"],
        ["gt", "şu tarihten sonra"],
        ["lt", "şu tarihten önce"],
        ["filled", "dolu"],
        ["empty", "boş"],
      ];
    case "text":
      return [
        ["eq", "şu"],
        ["ne", "şundan farklı"],
        ["filled", "dolu"],
        ["empty", "boş"],
      ];
    default:
      return [
        ["gte", "en az"],
        ["lte", "en çok"],
        ["gt", "şundan fazla"],
        ["lt", "şundan az"],
        ["eq", "eşittir"],
        ["ne", "eşit değildir"],
      ];
  }
}
/** The name of a comparison, also for one a kind does not normally offer (a time list that says "önce"). */
export function opName(kind: ValueKind, op: CondOp): string {
  const own = opsFor(kind).find(([k]) => k === op)?.[1];
  const early: Partial<Record<CondOp, string>> = { lt: "şundan önce", gt: "şundan sonra" };
  return (
    own ??
    (kind === "choice" || kind === "text" ? early[op] : undefined) ??
    opsFor("number").find(([k]) => k === op)?.[1] ??
    opsFor("choice").find(([k]) => k === op)?.[1] ??
    (op === "yes" ? "evet" : "hayır")
  );
}

function sayCompare(kind: ValueKind, op: CondOp, a: string, b: string): string {
  if (op === "in") return `${a} şunlardan biri: ${b}`;
  if (op === "notin") return `${a} şunların dışında: ${b}`;
  if (op === "eq") return `${a}: ${b}`;
  if (op === "has") return `${a} içinde ${b} var`;
  if (op === "hasnot") return `${a} içinde ${b} yok`;
  if (op === "ne") return `${a} şundan farklı: ${b}`;
  const number = kind === "number" || kind === "money";
  switch (op) {
    case "gte":
      return number ? `${a} en az ${b}` : `${a} ${b} ya da sonrası`;
    case "lte":
      return number ? `${a} en çok ${b}` : `${a} ${b} ya da öncesi`;
    case "gt":
      return number ? `${a} ${b} değerinden fazla` : `${a}, ${b} sonrasında`;
    default:
      return number ? `${a} ${b} değerinden az` : `${a}, ${b} öncesinde`;
  }
}

function sayCond(c: Cond, ctx: ExprContext): string {
  if (!c.a) return "henüz seçilmedi";
  const kind = calcKind(c.a, ctx);
  const a = sayCalc(c.a, ctx);
  if (c.op === "yes" || c.op === "no") return `${a}: ${opName("bool", c.op)}`;
  if (c.op === "empty" || c.op === "filled") return `${a} ${opName("choice", c.op)}`;
  const of: FlowValue | undefined =
    calcValue(c.a, ctx) ??
    (c.a.kind === "days"
      ? { ref: "", label: "", kind: "number", unit: "gün", group: "" }
      : undefined);
  const b = c.b ? sayAtom(c.b, ctx, of) : "…";
  // Yes/no compared with a literal, whichever way it was written.
  if (c.b?.kind === "bool" && (c.op === "eq" || c.op === "ne"))
    return `${a}: ${c.b.v === (c.op === "eq") ? "evet" : "hayır"}`;
  return sayCompare(kind, c.op, a, b);
}

export function sayCondition(c: Condition, ctx: ExprContext): string {
  const body = c.items.map((x) => sayCond(x, ctx)).join(c.join === "and" ? " ve " : " ya da ");
  return c.only ? `Yalnızca şu durumda (${sayCond(c.only, ctx)}): ${body}` : body;
}

/** Any expression the engine accepts, as a Turkish sentence. */
export function describe(x: unknown, ctx: ExprContext): string {
  const o = asOp(x);
  if (!o) return sayAtom(parseAtom(x ?? ""), ctx, undefined, true);
  const cond = parse(x);
  if (cond) return sayCondition(cond, ctx);
  const calc = parseCalc(x);
  if (calc.kind !== "one") return sayCalc(calc, ctx);
  const args = o.args.map((a) => describe(a, ctx));
  switch (o.op) {
    case "and":
      return args.map((a) => `(${a})`).join(" ve ");
    case "or":
      return args.map((a) => `(${a})`).join(" ya da ");
    case "not":
      return `şu geçerli değil: ${args[0]}`;
    case "coalesce":
      return `${args[0]} (boşsa ${args.slice(1).join(", ")})`;
    case "round":
      return `${args[0]} (yuvarlanmış)`;
    case "today":
    case "now":
      return "bugün";
    default:
      return args.join(", ");
  }
}

/* ---------- walking a definition ---------- */

/** Every value the given part of a definition reads. */
export function refsIn(x: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(x)) for (const v of x) refsIn(v, out);
  else if (x && typeof x === "object") {
    const v = (x as { var?: unknown }).var;
    if (typeof v === "string") out.add(v);
    else for (const y of Object.values(x)) refsIn(y, out);
  }
  return out;
}
/** Every policy rule the given part of a definition reads. */
export function codesIn(x: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(x)) for (const v of x) codesIn(v, out);
  else if (x && typeof x === "object") {
    const p = (x as { param?: unknown }).param;
    if (typeof p === "string") out.add(p);
    else for (const y of Object.values(x)) codesIn(y, out);
  }
  return out;
}

/** Renames a list option wherever the field is compared with it, so a rule does not stop matching silently. */
export function renameOption<T>(x: T, ref: string, from: string, to: string): T {
  if (Array.isArray(x)) return x.map((v) => renameOption(v, ref, from, to)) as T;
  if (!x || typeof x !== "object") return x;
  const o = asOp(x);
  if (o && (o.args[0] as { var?: unknown } | undefined)?.var === ref) {
    const swap = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(swap) : v === from ? to : renameOption(v, ref, from, to);
    return { ...x, args: [o.args[0], ...o.args.slice(1).map(swap)] };
  }
  return Object.fromEntries(
    Object.entries(x).map(([k, v]) => [k, renameOption(v, ref, from, to)]),
  ) as T;
}
