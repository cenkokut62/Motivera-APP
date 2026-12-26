"use client";

import { type ReactNode, useId } from "react";
import { t } from "../i18n";
import { cn } from "../lib";

export interface FieldControlProps {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby"?: string;
}

/** Label, control, hint and error wired together for screen readers (MASTER §6). */
export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (props: FieldControlProps) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": describedBy || undefined,
      })}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-[0.8125rem] text-foreground-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-[0.8125rem] font-medium text-danger">
          {t(error)}
        </p>
      )}
    </div>
  );
}

/** Inline message for a whole form or page: errors read out at once, success politely. */
export function Alert({
  tone = "danger",
  title,
  children,
  className,
}: {
  tone?: "danger" | "success" | "info";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const tones = {
    danger: "border-danger/30 bg-danger/[0.06] text-danger",
    success: "border-success/30 bg-success/[0.07] text-foreground",
    info: "border-primary/25 bg-accent-soft/60 text-foreground",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("rounded-control border px-3.5 py-2.5 text-sm", tones[tone], className)}
    >
      {title && <p className="font-semibold">{title}</p>}
      {children && (
        <div className={cn(title && "mt-0.5", tone !== "danger" && "text-foreground-muted")}>
          {children}
        </div>
      )}
    </div>
  );
}
