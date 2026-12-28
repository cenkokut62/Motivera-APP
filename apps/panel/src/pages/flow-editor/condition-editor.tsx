import { t } from "@motivera/ui/i18n";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  MoneyInput,
} from "@motivera/ui";
import { Plus, X } from "@motivera/ui/icons";
import { useMemo } from "react";
import { Chips, Choose, type Option, RuleNote, Segment, ruleChoices } from "./controls";
import {
  type Atom,
  type Calc,
  type Cond,
  type CondOp,
  type Condition,
  type ExprContext,
  type FlowValue,
  type MathOp,
  UNARY,
  type ValueKind,
  calcKind,
  calcValue,
  describe,
  findRule,
  findValue,
  opName,
  opsFor,
  sayCalc,
  sayCondition,
} from "./expr";

/** `picks`: what this step may look at. `ctx`: the name of everything, for showing what is already set. */
export interface EditorContext {
  ctx: ExprContext;
  picks: FlowValue[];
}
const BLANK: Cond = { a: null, op: "eq" };
const CALC: Option[] = [
  ["calc:days", t("İki tarih arasındaki gün")],
  ["calc:ratio", t("Bir tutarın diğerine oranı (%)")],
  ["calc:math", t("Topla, çıkar, çarp, böl")],
];

const refAtom = (ref: string): Atom => ({ kind: "ref", ref });
const TODAY: Atom = { kind: "today" };

/** The picker's code for a calculation, so "days since" and "days until" are one click on a date. */
function calcId(c: Calc | null): string {
  if (!c) return "";
  if (c.kind === "one")
    return c.a.kind === "ref" ? c.a.ref : c.a.kind === "param" ? `rule:${c.a.code}` : "other";
  if (c.kind === "days" && c.a.kind === "ref" && c.b.kind === "today") return `since:${c.a.ref}`;
  if (c.kind === "days" && c.b.kind === "ref" && c.a.kind === "today") return `until:${c.b.ref}`;
  return `calc:${c.kind}`;
}
function calcFrom(id: string): Calc {
  const cut = (n: number) => refAtom(id.slice(n));
  if (id.startsWith("rule:")) return { kind: "one", a: { kind: "param", code: id.slice(5) } };
  if (id.startsWith("since:")) return { kind: "days", a: cut(6), b: TODAY };
  if (id.startsWith("until:")) return { kind: "days", a: TODAY, b: cut(6) };
  if (id === "calc:days") return { kind: "days", a: refAtom(""), b: refAtom("") };
  if (id === "calc:ratio") return { kind: "ratio", a: refAtom(""), b: refAtom(""), digits: 1 };
  if (id === "calc:math") return { kind: "math", op: "sub", a: refAtom(""), b: refAtom("") };
  return { kind: "one", a: cut(0) };
}

/** What to look at: grouped by where it comes from, dates also as days passed and days left. */
export function ValuePicker({
  label,
  value,
  onChange,
  env,
  kinds,
  calc = true,
}: {
  label: string;
  value: Calc | null;
  onChange: (c: Calc) => void;
  env: EditorContext;
  /** Only these kinds of value. */
  kinds?: readonly ValueKind[];
  /** Also offer calculations and yes/no policy rules. */
  calc?: boolean;
}) {
  const { ctx, picks } = env;
  const groups = useMemo(() => {
    const g = new Map<string, Option[]>();
    const add = (name: string, o: Option) => g.set(name, [...(g.get(name) ?? []), o]);
    for (const v of picks) {
      if (!kinds || kinds.includes(v.kind)) add(v.group, [v.ref, v.label]);
      if (calc && v.kind === "date") {
        add(v.group, [`since:${v.ref}`, t("{field} üzerinden geçen gün", { field: v.label })]);
        add(v.group, [`until:${v.ref}`, t("{field} için kalan gün", { field: v.label })]);
      }
    }
    if (calc) {
      for (const r of ctx.rules)
        if (r.type === "boolean")
          add(t("Yönetmelik"), [`rule:${r.code}`, t('"{rule}" kuralı', { rule: r.label })]);
      for (const o of CALC) add(t("İki bilgiyle hesapla"), o);
    }
    return g;
  }, [picks, ctx.rules, kinds, calc]);
  const id = calcId(value);
  const listed = [...groups.values()].some((l) => l.some(([k]) => k === id));
  return (
    <Select value={id} onValueChange={(v) => v !== id && onChange(calcFrom(v))}>
      <SelectTrigger aria-label={label} className="w-full min-w-0">
        <SelectValue placeholder={t("Neye bakılsın?")} />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {value && id !== "" && !listed && <SelectItem value={id}>{sayCalc(value, ctx)}</SelectItem>}
        {[...groups].map(([name, list]) => (
          <SelectGroup key={name} aria-label={name}>
            <p aria-hidden className="px-2.5 pt-2 pb-1 text-xs font-medium text-foreground-muted">
              {name}
            </p>
            {list.map(([k, l]) => (
              <SelectItem key={k} value={k}>
                {l}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

const SOURCES: Record<string, string> = {
  fixed: t("Ben yazayım"),
  rule: t("Yönetmelikten"),
  ref: t("Başka bilgi"),
  day: t("Belirli tarih"),
};

/** The other side: typed, taken from a policy rule, or another value of the flow. */
export function AtomInput({
  label,
  value,
  onChange,
  env,
  kind,
  of,
  many,
}: {
  label: string;
  value: Atom | undefined;
  onChange: (a: Atom) => void;
  env: EditorContext;
  kind: ValueKind;
  /** The value it is compared with: gives the choices and the unit. */
  of?: FlowValue;
  many?: boolean;
}) {
  const { ctx, picks } = env;
  const number = kind === "number" || kind === "money";
  const rules = ctx.rules.filter((r) =>
    number
      ? r.type === "number"
      : kind === "choice" &&
        r.type === (many ? "multi_choice" : "choice") &&
        // A rule fits when it speaks about the same choices.
        (r.options ?? []).some((o) => of?.options?.some(([k]) => k === o)),
  );
  const others =
    many || kind === "multi"
      ? []
      : picks.filter(
          (v) =>
            v.ref !== of?.ref &&
            (number ? v.kind === "number" || v.kind === "money" : v.kind === kind),
        );
  const mode =
    value?.kind === "param"
      ? "rule"
      : value?.kind === "ref"
        ? "ref"
        : value?.kind === "raw"
          ? "raw"
          : value?.kind === "text" && kind === "date"
            ? "day"
            : "fixed";
  const modes = [
    "fixed",
    ...(kind === "date" ? ["day"] : []),
    ...(rules.length || mode === "rule" ? ["rule"] : []),
    ...(others.length || mode === "ref" ? ["ref"] : []),
  ];
  const rule = value?.kind === "param" ? findRule(value.code, ctx) : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {modes.length > 1 && (
        <Segment
          label={`${label}: nereden`}
          value={mode}
          options={modes.map((m): Option => [
            m,
            m === "fixed" && kind === "date" ? t("Bugün") : SOURCES[m]!,
          ])}
          onChange={(m) =>
            onChange(
              m === "rule"
                ? { kind: "param", code: rules.length === 1 ? rules[0]!.code : "" }
                : m === "ref"
                  ? refAtom("")
                  : m === "day"
                    ? { kind: "text", v: new Date().toLocaleDateString("sv-SE") }
                    : startAtom(kind, many),
            )
          }
        />
      )}
      {mode === "raw" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{describe((value as { v: unknown }).v, ctx)}</span>
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => onChange(startAtom(kind, many))}
          >
            {t("Değiştir")}
          </Button>
        </div>
      )}
      {mode === "rule" && (
        <>
          <Choose
            label={t("{field}: yönetmelik kuralı", { field: label })}
            value={(value as { code: string }).code}
            options={ruleChoices(rules, ctx)}
            placeholder={t("Yönetmelik kuralı seçin")}
            onChange={(code) => onChange({ kind: "param", code })}
          />
          {rule && <RuleNote rule={rule} ctx={ctx} />}
        </>
      )}
      {mode === "ref" && (
        <ValuePicker
          label={label}
          value={(value as { ref: string }).ref ? { kind: "one", a: value! } : null}
          calc={false}
          kinds={number ? ["number", "money"] : [kind]}
          env={env}
          onChange={(c) => onChange(c.a)}
        />
      )}
      {mode === "day" && (
        <Input
          type="date"
          aria-label={label}
          className="w-44"
          value={(value as { v: string }).v}
          onChange={(e) => onChange({ kind: "text", v: e.target.value })}
        />
      )}
      {mode === "fixed" &&
        kind !== "date" &&
        ((kind === "choice" || kind === "multi") && of?.options ? (
          many ? (
            <Chips
              label={label}
              options={of.options}
              value={value?.kind === "list" ? value.v : []}
              onChange={(v) => onChange({ kind: "list", v })}
            />
          ) : (
            <Choose
              label={label}
              value={value?.kind === "text" ? value.v : ""}
              options={of.options}
              onChange={(v) => onChange({ kind: "text", v })}
            />
          )
        ) : (
          <div className="flex items-center gap-2">
            {number && (kind === "money" || of?.unit === "TL") ? (
              <MoneyInput
                aria-label={label}
                className="max-w-48"
                value={value?.kind === "number" ? value.v : null}
                onChange={(v) => onChange({ kind: "number", v: v === "" ? null : Number(v) })}
              />
            ) : (
              <Input
                aria-label={label}
                type={number ? "number" : "text"}
                className={number ? "max-w-48" : undefined}
                value={
                  value?.kind === "number" ? (value.v ?? "") : value?.kind === "text" ? value.v : ""
                }
                onChange={(e) =>
                  onChange(
                    number
                      ? { kind: "number", v: e.target.value === "" ? null : Number(e.target.value) }
                      : { kind: "text", v: e.target.value },
                  )
                }
              />
            )}
            {number && (kind === "money" || of?.unit) && (
              <span className="text-sm text-foreground-muted">
                {kind === "money" ? "TL" : t(of!.unit!, undefined, "unit") /* i18n-stored */}
              </span>
            )}
          </div>
        ))}
    </div>
  );
}

function startAtom(kind: ValueKind, many?: boolean): Atom {
  if (many) return { kind: "list", v: [] };
  if (kind === "date") return TODAY;
  return kind === "number" || kind === "money"
    ? { kind: "number", v: null }
    : { kind: "text", v: "" };
}

const DAYS: FlowValue = { ref: "", label: "", kind: "number", unit: "gün", group: "" }; // i18n-stored
const PERCENT: FlowValue = { ref: "", label: "", kind: "number", unit: "%", group: "" };
const MATH: Option[] = [
  ["add", t("artı")],
  ["sub", t("eksi")],
  ["mul", t("çarpı")],
  ["div", t("bölü")],
];

/** The two sides of a calculation, shown only when one was chosen. */
export function CalcFields({
  value,
  onChange,
  env,
}: {
  value: Calc;
  onChange: (c: Calc) => void;
  env: EditorContext;
}) {
  if (value.kind === "one" || calcId(value).match(/^(since|until):/)) return null;
  const kind = value.kind === "days" ? "date" : "number";
  const side = (k: "a" | "b", label: string) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-[0.8125rem] text-foreground-muted">{label}</span>
      <AtomInput
        label={label}
        env={env}
        kind={kind}
        value={value[k]}
        onChange={(x) => onChange({ ...value, [k]: x })}
      />
    </div>
  );
  return (
    <div className="flex flex-col gap-3 rounded-control bg-surface-muted/60 p-3">
      {side(
        "a",
        value.kind === "days"
          ? t("İlk tarih")
          : value.kind === "ratio"
            ? t("Bu tutar")
            : t("İlk değer"),
      )}
      {value.kind === "math" && (
        <Choose
          label={t("İşlem")}
          value={value.op}
          options={MATH}
          className="w-32"
          onChange={(op) => onChange({ ...value, op: op as MathOp })}
        />
      )}
      {side(
        "b",
        value.kind === "days"
          ? t("Son tarih")
          : value.kind === "ratio"
            ? t("Şu tutarın yüzde kaçı")
            : t("İkinci değer"),
      )}
    </div>
  );
}

/** A yes/no value written as "= evet" reads the same as a plain yes. */
function shownOp(c: Cond, kind: ValueKind): CondOp {
  if (kind === "bool" && c.b?.kind === "bool") return c.b.v === (c.op === "eq") ? "yes" : "no";
  return c.op;
}

function CondRow({
  label,
  value,
  onChange,
  onRemove,
  env,
}: {
  label: string;
  value: Cond;
  onChange: (c: Cond) => void;
  onRemove?: () => void;
  env: EditorContext;
}) {
  const kind = calcKind(value.a, env.ctx);
  const of =
    calcValue(value.a, env.ctx) ??
    (value.a?.kind === "days" ? DAYS : value.a?.kind === "ratio" ? PERCENT : undefined);
  const op = shownOp(value, kind);
  const ops = opsFor(kind);
  if (!ops.some(([k]) => k === op)) ops.push([op, opName(kind, op)]);
  const many = op === "in" || op === "notin";

  function pickValue(a: Calc) {
    const k = calcKind(a, env.ctx);
    // Keep the comparison when it still fits the new value.
    if (k === kind && value.a && k !== "choice") return onChange({ ...value, a });
    const first = opsFor(k)[0]![0];
    const next: Cond = { a, op: first };
    if (!UNARY.includes(first)) next.b = startAtom(k, first === "in");
    onChange(next);
  }
  function pickOp(o: string) {
    const next = o as CondOp;
    const listy = next === "in" || next === "notin";
    if (UNARY.includes(next)) return onChange({ a: value.a, op: next });
    onChange({
      a: value.a,
      op: next,
      b: value.b && value.b.kind !== "bool" && listy === many ? value.b : startAtom(kind, listy),
    });
  }
  return (
    <div className="relative flex flex-col gap-3 rounded-card border border-border bg-background p-3.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <ValuePicker label={label} value={value.a} env={env} onChange={pickValue} />
        </div>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("{field}: kaldır", { field: label })}
            onClick={onRemove}
          >
            <X />
          </Button>
        )}
      </div>
      {value.a && (
        <>
          <CalcFields value={value.a} env={env} onChange={(a) => onChange({ ...value, a })} />
          <div className="grid items-start gap-2 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <Choose
              label={t("{field}: karşılaştırma", { field: label })}
              value={op}
              options={ops}
              onChange={pickOp}
            />
            {!UNARY.includes(op) && (
              <AtomInput
                label={t("{field}: değer", { field: label })}
                value={value.b}
                env={env}
                kind={kind}
                of={of}
                many={many}
                onChange={(b) => onChange({ ...value, b })}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Builds one or more plain comparisons; the sentence below always says what was built. */
export function ConditionEditor({
  value,
  onChange,
  env,
}: {
  value: Condition;
  onChange: (c: Condition) => void;
  env: EditorContext;
}) {
  const { items, only } = value;
  return (
    <div className="flex flex-col gap-3">
      {items.length > 1 && (
        <Segment
          label={t("Birden fazla şart")}
          value={value.join}
          options={[
            ["and", t("Hepsi sağlanmalı")],
            ["or", t("Biri yeterli")],
          ]}
          onChange={(j) => onChange({ ...value, join: j as "and" | "or" })}
        />
      )}
      {items.map((c, i) => (
        <CondRow
          key={i}
          label={t("{n}. şart", { n: i + 1 })}
          value={c}
          env={env}
          onChange={(x) => onChange({ ...value, items: items.map((y, j) => (j === i ? x : y)) })}
          onRemove={
            items.length > 1
              ? () => onChange({ ...value, items: items.filter((_, j) => j !== i) })
              : undefined
          }
        />
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={() => onChange({ ...value, items: [...items, BLANK] })}
      >
        <Plus />
        {t("Bir şart daha")}
      </Button>
      <label className="flex items-center gap-2.5 text-sm">
        <Switch
          checked={only !== null}
          onCheckedChange={(on) => onChange({ ...value, only: on ? BLANK : null })}
        />
        {t("Yalnızca belirli bir durumda uygulansın")}
      </label>
      {only && (
        <CondRow
          label={t("Hangi durumda")}
          value={only}
          env={env}
          onChange={(x) => onChange({ ...value, only: x })}
        />
      )}
      <p aria-live="polite" className="rounded-control bg-surface-muted px-3.5 py-2.5 text-sm">
        {items.some((c) => c.a) ? sayCondition(value, env.ctx) : t("Neye bakılacağını seçin.")}
      </p>
    </div>
  );
}

/** Names for facts that are not collected yet, on top of what the flow already has. */
export function editorContext(ctx: ExprContext, picks: FlowValue[]): EditorContext {
  return {
    picks,
    ctx: { ...ctx, values: [...ctx.values, ...picks.filter((v) => !findValue(v.ref, ctx))] },
  };
}
