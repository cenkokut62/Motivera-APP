import { type ReactNode, useId } from "react";
import logo from "../../../../brand/motivera-logo-on-light.svg";

export const inputClass =
  "h-11 w-full rounded-control border border-border-strong bg-background px-3 text-base text-foreground " +
  "placeholder:text-foreground-muted aria-[invalid=true]:border-danger";

export const primaryButtonClass =
  "h-11 w-full rounded-control bg-primary px-5 text-base font-semibold text-on-primary " +
  "transition-colors duration-(--duration-micro) hover:bg-primary-hover disabled:opacity-60";

export const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

/** Sign-in pages: one narrow column, tenant name as the heading (custom look comes with the setup wizard). */
export function AuthLayout({
  tenantName,
  title,
  children,
}: {
  tenantName?: string | null;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col px-6 py-10">
      <img src={logo} alt="Motivera" className="h-7 w-auto self-start" />
      <div className="mt-16 flex flex-col gap-1">
        {tenantName && <p className="font-mono text-sm text-foreground-muted">{tenantName}</p>}
        <h1 className="font-heading text-[28px] leading-tight font-semibold tracking-tight">
          {title}
        </h1>
      </div>
      <div className="mt-8 flex flex-col gap-6">{children}</div>
    </main>
  );
}

export interface FieldProps {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby"?: string;
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: (props: FieldProps) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": error ? `${id}-error` : undefined,
      })}
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function FormAlert({
  children,
  tone = "danger",
}: {
  children: ReactNode;
  tone?: "danger" | "success";
}) {
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={`border-l-2 pl-3 text-base ${tone === "danger" ? "border-danger text-danger" : "border-success text-foreground"}`}
    >
      {children}
    </p>
  );
}

export const secondaryButtonClass =
  "h-9 rounded-control border border-border-strong bg-background px-3 text-sm font-medium text-foreground " +
  "transition-colors duration-(--duration-micro) hover:bg-surface-muted disabled:opacity-60";

export const dangerButtonClass =
  "h-9 rounded-control bg-danger px-3 text-sm font-semibold text-on-primary " +
  "transition-opacity duration-(--duration-micro) hover:opacity-90 disabled:opacity-60";

export const compactPrimaryButtonClass =
  "h-9 rounded-control bg-primary px-3 text-sm font-semibold text-on-primary " +
  "transition-colors duration-(--duration-micro) hover:bg-primary-hover disabled:opacity-60";

/** Page heading row: title, optional one-line summary, at most one primary action (MASTER §8). */
export function PageHeader({
  title,
  summary,
  action,
}: {
  title: string;
  summary?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] leading-tight font-semibold tracking-tight">
          {title}
        </h1>
        {summary && <p className="text-sm text-foreground-muted">{summary}</p>}
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "warning";
}) {
  const tones = {
    neutral: "border border-border text-foreground-muted",
    accent: "bg-accent-soft text-on-accent-soft",
    warning: "border border-warning/40 text-warning",
  };
  return (
    <span
      className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
