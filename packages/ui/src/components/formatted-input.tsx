"use client";
import {
  formatIban,
  moneyText,
  moneyValue,
  parseMoney,
  typeIban,
  typeMoney,
} from "@motivera/shared";
import { type ChangeEvent, type ComponentProps, useEffect, useRef, useState } from "react";
import { cn } from "../lib";
import { Input } from "./input";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "size" | "type"> & {
  size?: "md" | "lg";
};

/**
 * Keeps the caret behind the same characters after the text is regrouped. Backspace or
 * delete on a separator alone removes the neighbouring digit instead of doing nothing.
 */
function retype(
  e: ChangeEvent<HTMLInputElement>,
  before: string,
  format: (raw: string) => string,
  keep: RegExp,
) {
  const el = e.target;
  const type = (e.nativeEvent as InputEvent).inputType ?? "";
  let raw = el.value;
  let caret = el.selectionStart ?? raw.length;
  const count = (s: string) => (s.match(keep) ?? []).length;
  if (type.startsWith("delete") && count(raw) === count(before)) {
    const at = type === "deleteContentForward" ? caret : caret - 1;
    if (at >= 0) {
      raw = raw.slice(0, at) + raw.slice(at + 1);
      caret = at;
    }
  }
  const left = count(raw.slice(0, caret));
  const text = format(raw);
  let next = 0;
  for (let seen = 0; next < text.length && seen < left; next++) seen += count(text[next]!);
  // Written now, so React finds nothing to change and leaves the caret; a later frame
  // would race the next key.
  el.value = text;
  el.setSelectionRange(next, next);
  return text;
}

/**
 * Lira amount, typed the Turkish way (1.250,50). `onChange` gets the canonical string
 * ("1250.5", "" when empty), so `Number()` on it is always safe.
 */
export function MoneyInput({
  value,
  onChange,
  onBlur,
  className,
  ...props
}: Props & {
  value: string | number | null | undefined;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(() => moneyText(value));
  // A value set from outside replaces what is shown; our own echo must not.
  const emitted = useRef(value == null ? "" : String(value));
  useEffect(() => {
    const next = value == null ? "" : String(value);
    if (next === emitted.current) return;
    if (next && emitted.current && Number(next) === Number(emitted.current)) return;
    emitted.current = next;
    setText(moneyText(next));
  }, [value]);

  function change(e: ChangeEvent<HTMLInputElement>) {
    const event = e.nativeEvent as InputEvent;
    let shown: string;
    // Typing or deleting: dots are ours. Phone keyboards compose, so their data is the
    // whole word; anything else longer than a key was pasted or filled.
    if (
      event.data?.length === 1 ||
      event.inputType === "insertCompositionText" ||
      event.inputType?.startsWith("delete")
    ) {
      // The dot on a keyboard means the comma.
      if (event.data?.endsWith(".")) {
        const at = (e.target.selectionStart ?? 1) - 1;
        e.target.value = `${e.target.value.slice(0, at)},${e.target.value.slice(at + 1)}`;
        e.target.setSelectionRange(at + 1, at + 1);
      }
      shown = retype(e, text, typeMoney, /[\d,]/g);
    } else {
      const n = parseMoney(e.target.value.replace(/[^\d.,]/g, ""));
      shown = n == null || Number.isNaN(n) ? "" : typeMoney(n.toFixed(2).replace(".", ","));
    }
    setText(shown);
    emitted.current = moneyValue(shown);
    onChange(emitted.current);
  }

  return (
    <Input
      autoComplete="off"
      {...props}
      type="text"
      inputMode="decimal"
      className={cn("tabular-nums", className)}
      value={text}
      onChange={change}
      onBlur={(e) => {
        setText(moneyText(emitted.current));
        onBlur?.(e);
      }}
    />
  );
}

/** Turkish IBAN in groups of four. `onChange` gets "TR…" without spaces, "" when empty. */
export function IbanInput({
  value,
  onChange,
  className,
  ...props
}: Props & { value: string; onChange: (iban: string) => void }) {
  const text = formatIban(value);
  return (
    <Input
      placeholder="TRXX XXXX XXXX XXXX XXXX XXXX XX"
      autoComplete="off"
      spellCheck={false}
      {...props}
      type="text"
      inputMode="numeric"
      className={cn("tabular-nums", className)}
      value={text}
      onChange={(e) =>
        onChange(typeIban(retype(e, text, (raw) => formatIban(typeIban(raw)), /\d/g)))
      }
    />
  );
}
