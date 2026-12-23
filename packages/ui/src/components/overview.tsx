"use client";

import type { LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "../lib";

export type IconTone = "neutral" | "accent" | "success" | "warning" | "danger";

const iconTones: Record<IconTone, string> = {
  neutral: "bg-surface-muted text-foreground-muted",
  accent: "bg-accent-soft text-on-accent-soft",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger/10 text-danger",
};

/** Icon of a module, figure or status (MASTER §7). Decorative: the text beside it carries the meaning. */
export function IconTile({
  icon: Icon,
  tone = "neutral",
  size = "sm",
}: {
  icon: LucideIcon;
  tone?: IconTone;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-control",
        size === "sm" ? "size-8" : "size-10",
        iconTones[tone],
      )}
    >
      <Icon className={size === "sm" ? "size-4" : "size-5"} strokeWidth={1.5} />
    </span>
  );
}

/** Titled card of a start page. */
export function Block({
  title,
  icon,
  note,
  action,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-card border border-border bg-background p-4 shadow-shell sm:p-5">
      <div className="mb-3 flex items-center gap-3">
        {icon && <IconTile icon={icon} tone="accent" />}
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-base font-semibold">{title}</h2>
          {note && <p className="text-xs text-foreground-muted">{note}</p>}
        </div>
        {action && <div className="shrink-0 text-sm">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** One card, hairlines between the figures. */
export function Figures({ children }: { children: ReactNode }) {
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-card border border-border bg-border shadow-shell">
      {children}
    </dl>
  );
}

/** A link in `label` covers the whole cell when it carries `figureLinkClass`. */
export const figureLinkClass = "after:absolute after:inset-0 hover:underline underline-offset-4";

export function Figure({
  icon,
  tone = "accent",
  label,
  value,
  note,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  label: ReactNode;
  value: string | number;
  note: string;
}) {
  return (
    <div className="relative flex grow basis-[45%] flex-col gap-1 bg-background p-4 sm:p-5 lg:basis-0">
      <dt className="flex flex-col gap-3 text-sm text-foreground-muted">
        <IconTile icon={icon} tone={tone} size="md" />
        {label}
      </dt>
      {/* The key replays the entrance when a refresh brings a new value. */}
      <dd
        key={value}
        className="animate-[mv-pop-in_var(--duration-panel)_var(--ease-enter)] font-heading text-[22px] leading-tight font-semibold tabular-nums sm:text-[28px]"
      >
        {value}
      </dd>
      <dd className="text-xs text-foreground-muted">{note}</dd>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-6 motion-safe:animate-pulse">
      <span className="sr-only">Yükleniyor</span>
      <div className="h-36 rounded-card bg-surface-muted" />
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="h-64 rounded-card bg-surface-muted" />
        <div className="h-64 rounded-card bg-surface-muted" />
      </div>
    </div>
  );
}

/**
 * Loads now, then once a minute while the tab is visible. After a failed refresh the last data stays.
 * `load` must be stable (useCallback); null loads nothing.
 */
export function usePolled<T>(load: (() => PromiseLike<{ data: unknown; error: unknown }>) | null): {
  data: T | null;
  failed: boolean;
} {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!load) return;
    let on = true;
    const run = async () => {
      const { data: d, error } = await load();
      if (!on) return;
      setFailed(Boolean(error));
      if (!error) setData(d as T);
    };
    void run();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void run();
    }, 60_000);
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [load]);
  return { data, failed };
}
