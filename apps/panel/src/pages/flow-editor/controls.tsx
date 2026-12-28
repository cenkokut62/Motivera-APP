import { t } from "@motivera/ui/i18n";
import {
  Button,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  MoneyInput,
} from "@motivera/ui";
import { Plus, X } from "@motivera/ui/icons";
import type { ReactNode } from "react";
import { sentenceParts } from "../policy-values";
import { type ExprContext, type Rule, describe, findRule, ruleValue } from "./expr";

export type Option = [value: string, label: string];

/** A list of choices without a visible label; `Pick` adds one. */
export function Choose({
  label,
  id,
  value,
  options,
  onChange,
  placeholder = t("Seçin"),
  className,
}: {
  label?: string;
  id?: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label} className={cn("w-full min-w-0", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([k, l]) => (
          <SelectItem key={k} value={k}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Pick({
  label,
  hint,
  ...rest
}: Omit<Parameters<typeof Choose>[0], "label" | "id"> & { label: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(p) => <Choose {...rest} id={p.id} />}
    </Field>
  );
}

export function Num({
  label,
  value,
  onChange,
  hint,
  min,
  max,
}: {
  label: string;
  value: unknown;
  onChange: (v: number | undefined) => void;
  hint?: string;
  min?: number;
  max?: number;
}) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          type="number"
          min={min}
          max={max}
          value={typeof value === "number" ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      )}
    </Field>
  );
}

/** Two or three exclusive choices side by side. */
export function Segment({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex w-fit max-w-full flex-wrap gap-1 rounded-control bg-surface-muted p-1"
    >
      {options.map(([k, l]) => (
        <label
          key={k}
          className={cn(
            "cursor-pointer rounded-[7px] px-2.5 py-1 text-[0.8125rem] has-focus-visible:ring-2 has-focus-visible:ring-ring",
            k === value
              ? "bg-background font-medium text-foreground shadow-(--shadow-control)"
              : "text-foreground-muted hover:text-foreground",
          )}
        >
          <input
            type="radio"
            className="sr-only"
            name={label}
            checked={k === value}
            onChange={() => onChange(k)}
          />
          {l}
        </label>
      ))}
    </div>
  );
}

/** Tick any of a short list; a long one scrolls. */
export function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  // A choice that is no longer offered stays visible, so it can be taken out.
  const all = [
    ...options,
    ...value.filter((v) => !options.some(([k]) => k === v)).map((v): Option => [v, v]),
  ];
  return (
    <div
      role="group"
      aria-label={label}
      className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto p-0.5"
    >
      {all.map(([k, l]) => {
        const on = value.includes(k);
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== k) : [...value, k])}
            className={cn(
              "rounded-full px-3 py-1.5 text-[0.8125rem] ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              on
                ? "bg-primary font-medium text-on-primary ring-primary"
                : "bg-background text-foreground ring-border-input hover:ring-border-strong/50",
            )}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Rows<T>({
  items,
  onChange,
  blank,
  add,
  children,
}: {
  items: T[];
  onChange: (l: T[]) => void;
  blank: T;
  add: string;
  children: (item: T, set: (v: T) => void, i: number) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((it, i) => (
        <div
          key={i}
          className="relative flex flex-col gap-2 rounded-card border border-border p-3 pr-10"
        >
          {children(it, (v) => onChange(items.map((x, j) => (j === i ? v : x))), i)}
          <button
            type="button"
            aria-label={t("Kaldır")}
            className="absolute top-2 right-2 rounded p-1 text-foreground-muted hover:bg-surface-muted"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => onChange([...items, blank])}
      >
        <Plus />
        {add}
      </Button>
    </div>
  );
}

/** The policy rule a value comes from, as its sentence with today's value. */
export function RuleNote({ rule, ctx }: { rule: Rule; ctx: ExprContext }) {
  const [before, after] = sentenceParts(rule);
  return (
    <p className="text-[0.8125rem] text-foreground-muted">
      {before}
      <strong className="font-semibold text-foreground">{ruleValue(rule, ctx)}</strong>
      {after}
      <span className="block">{t("Yönetmelikte değişince burada da değişir.")}</span>
    </p>
  );
}

export const ruleChoices = (rules: Rule[], ctx: ExprContext): Option[] =>
  rules.map((r) => [r.code, `${r.label}: ${ruleValue(r, ctx)}`]);

/** A number or date that is typed, or follows a policy rule. `none` allows leaving it out. */
export function LimitField({
  label,
  value,
  onChange,
  ctx,
  unit,
  date,
  none,
}: {
  label: string;
  value: unknown;
  onChange: (v: unknown) => void;
  ctx: ExprContext;
  unit?: string;
  date?: boolean;
  /** Name of the "no limit" choice; absent when a value is required. */
  none?: string;
}) {
  const o = value as { param?: string; op?: string } | undefined | null;
  const rules = date ? [] : ctx.rules.filter((r) => r.type === "number");
  const mode =
    value === undefined || value === null
      ? "none"
      : typeof value !== "object"
        ? "fixed"
        : typeof o?.param === "string"
          ? "rule"
          : o?.op === "today"
            ? "today"
            : "other";
  const rule = o?.param ? findRule(o.param, ctx) : undefined;
  const modes: Option[] = [
    ...(none ? [["none", none] as Option] : []),
    ["fixed", date ? t("Belirli tarih") : t("Sabit değer")],
    ...(date ? [["today", t("Bugün")] as Option] : []),
    ...(rules.length || mode === "rule" ? [["rule", t("Yönetmelikten")] as Option] : []),
    ...(mode === "other" ? [["other", t("Hesaplanan")] as Option] : []),
  ];
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <Segment
        label={label}
        value={mode === "none" && !none ? "fixed" : mode}
        options={modes}
        onChange={(m) =>
          onChange(
            m === "none"
              ? undefined
              : m === "today"
                ? { op: "today" }
                : m === "rule"
                  ? { param: rules[0]?.code ?? "" }
                  : m === "fixed"
                    ? date
                      ? new Date().toLocaleDateString("sv-SE") // i18n-stored
                      : 1
                    : value,
          )
        }
      />
      {(mode === "fixed" || (mode === "none" && !none)) && (
        <div className="flex items-center gap-2">
          {unit === "TL" && !date ? (
            <MoneyInput
              aria-label={label}
              className="max-w-48"
              value={value as number | undefined}
              onChange={(v) => onChange(v === "" ? undefined : Number(v))}
            />
          ) : (
            <Input
              aria-label={label}
              type={date ? "date" : "number"}
              className="max-w-48"
              value={value === undefined || value === null ? "" : String(value)}
              onChange={(e) =>
                onChange(
                  e.target.value === ""
                    ? undefined
                    : date
                      ? e.target.value
                      : Number(e.target.value),
                )
              }
            />
          )}
          {unit && <span className="text-sm text-foreground-muted">{unit}</span>}
        </div>
      )}
      {mode === "rule" && (
        <>
          <Choose
            label={t("{label}: yönetmelik kuralı", { label })}
            value={o!.param!}
            options={ruleChoices(rules, ctx)}
            placeholder={t("Yönetmelik kuralı seçin")}
            onChange={(code) => onChange({ param: code })}
          />
          {rule && <RuleNote rule={rule} ctx={ctx} />}
        </>
      )}
      {mode === "other" && <p className="text-sm">{describe(value, ctx)}</p>}
    </div>
  );
}
