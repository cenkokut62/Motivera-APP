import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@motivera/ui";
import { useState } from "react";

/** What an expression may refer to; filled by the editor from the form and the other nodes. */
export interface ExprContext {
  inputKeys: string[];
  vars: string[];
}

type Operand =
  | { kind: "input" | "var" | "param" | "text"; v: string }
  | { kind: "number"; v: number }
  | { kind: "bool"; v: boolean };

const OPS: [string, string][] = [
  ["eq", "eşittir"],
  ["ne", "eşit değildir"],
  ["gt", "büyüktür"],
  ["gte", "büyük ya da eşittir"],
  ["lt", "küçüktür"],
  ["lte", "küçük ya da eşittir"],
  ["add", "artı"],
  ["sub", "eksi"],
  ["mul", "çarpı"],
  ["div", "bölü"],
];
const KINDS: [Operand["kind"], string][] = [
  ["input", "Form alanı"],
  ["var", "Hesaplanan değer"],
  ["param", "Yönetmelik değeri"],
  ["number", "Sayı"],
  ["text", "Metin"],
  ["bool", "Evet / Hayır"],
];

export function toOperand(x: unknown): Operand | null {
  if (typeof x === "number") return { kind: "number", v: x };
  if (typeof x === "boolean") return { kind: "bool", v: x };
  if (typeof x === "string") return { kind: "text", v: x };
  if (x && typeof x === "object") {
    const o = x as { var?: unknown; param?: unknown };
    if (typeof o.param === "string") return { kind: "param", v: o.param };
    if (typeof o.var === "string")
      return o.var.startsWith("input.")
        ? { kind: "input", v: o.var.slice(6) }
        : { kind: "var", v: o.var.replace(/^vars\./, "") };
  }
  return null;
}

export function fromOperand(o: Operand): unknown {
  if (o.kind === "input") return { var: `input.${o.v}` };
  if (o.kind === "var") return { var: `vars.${o.v}` };
  if (o.kind === "param") return { param: o.v };
  return o.v;
}

export type Parsed = { a: Operand; op?: string; b?: Operand };

export function parse(x: unknown): Parsed | null {
  const single = toOperand(x);
  if (single) return { a: single };
  const e = x as { op?: unknown; args?: unknown[] } | null;
  if (e && typeof e.op === "string" && OPS.some(([k]) => k === e.op) && e.args?.length === 2) {
    const a = toOperand(e.args[0]);
    const b = toOperand(e.args[1]);
    if (a && b) return { a, op: e.op, b };
  }
  return null;
}

export function build(p: Parsed): unknown {
  return p.op && p.b ? { op: p.op, args: [fromOperand(p.a), fromOperand(p.b)] } : fromOperand(p.a);
}

function OperandEditor({
  value,
  onChange,
  ctx,
  label,
}: {
  value: Operand;
  onChange: (o: Operand) => void;
  ctx: ExprContext;
  label: string;
}) {
  const list = value.kind === "input" ? ctx.inputKeys : value.kind === "var" ? ctx.vars : null;
  return (
    <div className="grid min-w-0 grid-cols-[9rem_minmax(0,1fr)] gap-1.5">
      <Select
        value={value.kind}
        onValueChange={(k) => {
          const kind = k as Operand["kind"];
          onChange(
            kind === "number"
              ? { kind, v: 0 }
              : kind === "bool"
                ? { kind, v: true }
                : { kind, v: "" },
          );
        }}
      >
        <SelectTrigger aria-label={`${label}: tür`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {KINDS.map(([k, l]) => (
            <SelectItem key={k} value={k}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value.kind === "bool" ? (
        <Select
          value={String(value.v)}
          onValueChange={(v) => onChange({ kind: "bool", v: v === "true" })}
        >
          <SelectTrigger aria-label={label} className="min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Evet</SelectItem>
            <SelectItem value="false">Hayır</SelectItem>
          </SelectContent>
        </Select>
      ) : list && list.length > 0 ? (
        <Select
          value={value.v as string}
          onValueChange={(v) => onChange({ kind: value.kind, v } as Operand)}
        >
          <SelectTrigger aria-label={label} className="min-w-0">
            <SelectValue placeholder="Seçin" />
          </SelectTrigger>
          <SelectContent>
            {list.map((k) => (
              <SelectItem key={k} value={k}>
                {k}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          aria-label={label}
          className="min-w-0"
          type={value.kind === "number" ? "number" : "text"}
          placeholder={value.kind === "param" ? "P-09" : undefined}
          value={String(value.v)}
          onChange={(e) =>
            onChange(
              value.kind === "number"
                ? { kind: "number", v: Number(e.target.value) }
                : ({ kind: value.kind, v: e.target.value } as Operand),
            )
          }
        />
      )}
    </div>
  );
}

/** A value or a comparison/calculation of two values; anything more complex edits as JSON. */
export function ExprField({
  label,
  value,
  onChange,
  ctx,
}: {
  label: string;
  value: unknown;
  onChange: (v: unknown) => void;
  ctx: ExprContext;
}) {
  const parsed = parse(value);
  const [raw, setRaw] = useState<string>();
  const [rawError, setRawError] = useState(false);
  if (!parsed || raw !== undefined)
    return (
      <div className="flex flex-col gap-1">
        <Textarea
          aria-label={`${label} (JSON)`}
          rows={3}
          className="font-mono text-[0.8125rem]"
          aria-invalid={rawError}
          value={raw ?? JSON.stringify(value, null, 1)}
          onChange={(e) => {
            setRaw(e.target.value);
            try {
              onChange(JSON.parse(e.target.value));
              setRawError(false);
            } catch {
              setRawError(true);
            }
          }}
          onBlur={() => !rawError && parse(value) && setRaw(undefined)}
        />
        {rawError && <span className="text-[0.8125rem] text-danger">Geçerli bir ifade değil</span>}
      </div>
    );
  const set = (p: Parsed) => onChange(build(p));
  return (
    <div className="flex flex-col gap-1.5">
      <OperandEditor
        label={label}
        ctx={ctx}
        value={parsed.a}
        onChange={(a) => set({ ...parsed, a })}
      />
      <div className="flex flex-col gap-1.5">
        <Select
          value={parsed.op ?? "none"}
          onValueChange={(op) =>
            op === "none"
              ? set({ a: parsed.a })
              : set({ a: parsed.a, op, b: parsed.b ?? { kind: "number", v: 0 } })
          }
        >
          <SelectTrigger aria-label={`${label}: işlem`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Tek değer</SelectItem>
            {OPS.map(([k, l]) => (
              <SelectItem key={k} value={k}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {parsed.b && (
          <OperandEditor
            label={`${label}: ikinci değer`}
            ctx={ctx}
            value={parsed.b}
            onChange={(b) => set({ ...parsed, b })}
          />
        )}
      </div>
    </div>
  );
}
