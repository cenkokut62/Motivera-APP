export type FieldType =
  "text" | "number" | "money" | "date" | "date_range" | "list" | "person" | "file" | "consent";

export interface FormField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  show_if?: unknown;
}

type Values = Record<string, unknown>;

/**
 * Client mirror of `show_if` for the common case (a field equals / differs from a value). Anything else
 * shows the field; the server decides for real (doc §9), so this only hides what is clearly irrelevant.
 */
export function isVisible(f: FormField, values: Values): boolean {
  const e = f.show_if as { op?: string; args?: [{ var?: string }, unknown] } | undefined;
  if (!e || (e.op !== "eq" && e.op !== "ne") || !e.args || typeof e.args[0]?.var !== "string")
    return true;
  const key = e.args[0].var.replace(/^input\./, "");
  const same = values[key] === e.args[1];
  return e.op === "eq" ? same : !same;
}

/** Sends only visible, filled fields; empty strings are left out so "required" is the server's call. */
export function cleanValues(fields: FormField[], values: Values): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = values[f.key];
    if (!isVisible(f, values) || v === undefined || v === "") continue;
    // An unticked consent is "not given": left out, so "required" is the server's call.
    if (f.type === "consent" && v !== true) continue;
    if (f.type === "number" || f.type === "money") out[f.key] = Number(v);
    else out[f.key] = v;
  }
  return out;
}
