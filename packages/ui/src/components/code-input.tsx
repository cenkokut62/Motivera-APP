"use client";

// One-time code boxes on animate-ui's input-otp primitive (MIT + Commons Clause, animate-ui.com):
// digits land with a spring and the focus ring glides between boxes. input-otp keeps a real
// <input> underneath, so paste, autofill (autocomplete="one-time-code") and screen readers work.
// Reduced motion: the primitive turns its animations off.
import {
  OTPInput,
  OTPInputContext,
  REGEXP_ONLY_DIGITS,
} from "@animate-ui/react/primitives/input-otp";
import { use } from "react";
import { cn } from "../lib";

function Slot({ index, invalid }: { index: number; invalid?: boolean }) {
  const slot = use(OTPInputContext).slots[index];
  return (
    <div
      data-slot="input-otp-slot"
      data-active={slot?.isActive}
      className={cn(
        "relative flex h-14 w-11 items-center justify-center bg-background font-heading text-2xl font-semibold tabular-nums sm:w-12",
        "shadow-[inset_0_0_0_1px_var(--border-input)] transition-shadow duration-(--duration-micro)",
        "first:rounded-l-control last:rounded-r-control [&:not(:first-child)]:-ml-px",
        "data-[active=true]:z-10 data-[active=true]:shadow-[inset_0_0_0_2px_color-mix(in_oklab,var(--primary)_75%,transparent),0_0_0_4px_color-mix(in_oklab,var(--ring)_16%,transparent)]",
        invalid && "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--danger)_60%,transparent)]",
      )}
    >
      {slot?.char}
      {slot?.hasFakeCaret && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span className="h-6 w-px bg-foreground motion-safe:animate-pulse" />
        </span>
      )}
    </div>
  );
}

/** A numeric one-time code in boxes, split in the middle (3 + 3 for six digits). */
export function CodeInput({
  id,
  value,
  onChange,
  onComplete,
  length = 6,
  invalid,
  disabled,
  autoFocus,
  ...aria
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  const half = Math.ceil(length / 2);
  const group = (from: number, to: number) => (
    <div className="flex items-center">
      {Array.from({ length: to - from }, (_, i) => (
        <Slot key={from + i} index={from + i} invalid={invalid} />
      ))}
    </div>
  );
  return (
    <OTPInput
      id={id}
      maxLength={length}
      pattern={REGEXP_ONLY_DIGITS}
      inputMode="numeric"
      autoComplete="one-time-code"
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      disabled={disabled}
      autoFocus={autoFocus}
      aria-invalid={invalid || undefined}
      {...aria}
      containerClassName="flex items-center gap-3 has-disabled:opacity-60"
    >
      {group(0, half)}
      <span aria-hidden className="h-0.5 w-3 rounded-full bg-border-strong" />
      {group(half, length)}
    </OTPInput>
  );
}
