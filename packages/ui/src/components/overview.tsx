"use client";

import { AnimateIcon } from "@animate-ui/react/icons";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import {
  Children,
  type ComponentProps,
  type ComponentType,
  type FormEventHandler,
  type ReactElement,
  type ReactNode,
  isValidElement,
  useEffect,
  useId,
  useState,
} from "react";
import { cn } from "../lib";

/** Any icon of the animate-ui set. */
export type AnimatedIcon = ComponentType<{ className?: string }>;

export type IconTone = "neutral" | "accent" | "success" | "warning" | "danger";

const iconTones: Record<IconTone, string> = {
  neutral: "bg-background text-foreground ring-1 ring-border",
  accent: "bg-background text-foreground shadow-(--shadow-control) ring-1 ring-border",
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
  icon: AnimatedIcon;
  tone?: IconTone;
  size?: "sm" | "md";
}) {
  return (
    <span
      data-slot="icon-tile"
      data-tone={tone}
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full",
        size === "sm" ? "size-8" : "size-10",
        iconTones[tone],
      )}
    >
      <Icon className={size === "sm" ? "size-[1.125rem]" : "size-5"} />
    </span>
  );
}

/** Titled card: grey frame with the heading, white body. */
export function Block({
  title,
  note,
  icon,
  action,
  as: Tag = "section",
  className,
  bodyClassName,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title" | "onSubmit"> & {
  title: ReactNode;
  note?: ReactNode;
  icon?: AnimatedIcon;
  action?: ReactNode;
  as?: "section" | "form";
  noValidate?: boolean;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  /** The body holds rows by default; a form or text passes its own padding (blockBodyClass). */
  bodyClassName?: string;
}) {
  const id = useId();
  const Comp = Tag as "section";
  return (
    <Comp
      data-slot="block"
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col rounded-shell border border-border bg-card p-2 shadow-shell",
        className,
      )}
      {...(props as ComponentProps<"section">)}
    >
      <AnimateIcon animateOnHover asChild>
        <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-2.5 pt-1 pb-2.5">
          {icon && <IconTile icon={icon} tone="accent" size="md" />}
          <div className="min-w-0 flex-1 basis-48">
            <h2 id={id} className="font-heading text-base leading-snug font-semibold">
              {title}
            </h2>
            {note && (
              <div className="max-w-prose text-[0.8125rem] text-foreground-muted">{note}</div>
            )}
          </div>
          {action && (
            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{action}</div>
          )}
        </div>
      </AnimateIcon>
      <div
        data-slot="block-body"
        className={cn(
          "min-w-0 flex-1 rounded-card border border-border/70 bg-background p-1.5",
          bodyClassName,
        )}
      >
        {children}
      </div>
    </Comp>
  );
}

/** Body of a Block that holds a form or text instead of rows. */
export const blockBodyClass = "flex flex-col gap-4 p-4 sm:p-5";

/**
 * Rows of a card; one surface glides to the row under the pointer (animate-ui Highlight).
 * Children are <li> or <Row>. `framed` draws the grey frame for a list outside a Block.
 */
export function Rows({
  children,
  framed,
  className,
}: {
  children: ReactNode;
  framed?: boolean;
  className?: string;
}) {
  const list = (
    <Highlight
      mode="parent"
      controlledItems
      hover
      className="rounded-control bg-surface-muted"
      containerClassName="min-w-0"
    >
      <ul className={cn("relative z-[1] flex flex-col", className)}>
        {Children.map(children, (c, i) =>
          isValidElement<{ children?: ReactNode }>(c) ? (
            <HighlightItem asChild value={`r${i}`}>
              {c}
            </HighlightItem>
          ) : (
            c
          ),
        )}
      </ul>
    </Highlight>
  );
  return framed ? (
    <div data-slot="rows" className="framed min-w-0 p-1.5">
      {list}
    </div>
  ) : (
    list
  );
}

export function Row({
  lead,
  title,
  detail,
  children,
  ...rest
}: Omit<ComponentProps<"li">, "title"> & {
  lead?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <AnimateIcon animateOnHover asChild {...(rest as object)}>
      <li
        data-slot="row"
        className="relative flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 py-2.5"
      >
        {lead}
        <span className="flex min-w-0 flex-1 basis-40 flex-col">
          <span className="text-sm font-medium [overflow-wrap:anywhere]">{title}</span>
          {detail && <span className="text-[0.8125rem] text-foreground-muted">{detail}</span>}
        </span>
        {children && (
          <span className="flex max-w-full flex-wrap items-center gap-2">{children}</span>
        )}
      </li>
    </AnimateIcon>
  );
}

/** Figure cards; the tinted surface glides from card to card. */
export function Figures({ children }: { children: ReactNode }) {
  return (
    <Highlight
      controlledItems
      hover
      className="inset-0 rounded-shell border border-tint bg-linear-to-br from-card from-35% to-tint/60"
    >
      <dl
        data-slot="figures"
        className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 xl:grid-cols-4"
      >
        {Children.toArray(children).map((c, i) => (
          <HighlightItem
            key={i}
            value={`f${i}`}
            className="flex min-w-0 rounded-shell border border-border bg-card shadow-shell"
          >
            {c as ReactElement<{ className?: string }>}
          </HighlightItem>
        ))}
      </dl>
    </Highlight>
  );
}

/** A link in `label` covers the whole cell when it carries `figureLinkClass`. */
export const figureLinkClass = "after:absolute after:inset-0";

export function Figure({
  icon,
  tone = "accent",
  label,
  value,
  note,
  className,
  ...rest
}: {
  icon: AnimatedIcon;
  tone?: IconTone;
  label: ReactNode;
  /** A number rolls to its new value; text (money) is shown as it is. */
  value: number | string;
  note: string;
  className?: string;
}) {
  return (
    <AnimateIcon animateOnHover asChild>
      <div {...rest} className={cn("flex w-full flex-col gap-3 p-3 sm:p-3.5", className)}>
        <dt className="flex items-center gap-3 text-sm font-medium">
          <IconTile icon={icon} tone={tone} size="md" />
          {label}
        </dt>
        <dd className="px-1 font-heading text-[1.75rem] leading-tight font-medium tracking-[-0.02em] tabular-nums sm:text-[2.125rem]">
          {typeof value === "number" ? (
            <SlidingNumber number={value} thousandSeparator="." decimalSeparator="," />
          ) : (
            value
          )}
        </dd>
        <dd className="mt-auto rounded-control bg-foreground/[0.045] px-3 py-2 text-[0.8125rem] text-foreground-muted">
          {note}
        </dd>
      </div>
    </AnimateIcon>
  );
}

/** One strip of short facts about a record (firm, person); Figures is for the big numbers of a start page. */
export function Facts({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section data-slot="facts" aria-label={label} className="framed min-w-0">
      <dl className="grid gap-px overflow-hidden rounded-card bg-border/70 sm:grid-cols-2 xl:grid-cols-4">
        {children}
      </dl>
    </section>
  );
}

export function Fact({
  icon,
  tone = "neutral",
  label,
  value,
  note,
  part,
}: {
  icon: AnimatedIcon;
  tone?: IconTone;
  label: string;
  value: string;
  note: string;
  /** 0 to 1: a bar under the text, which says the same. */
  part?: number;
}) {
  return (
    <AnimateIcon animateOnHover asChild>
      <div className="relative flex min-w-0 flex-col bg-background py-4 pr-4 pl-[4.25rem]">
        <dt className="text-[0.8125rem] text-foreground-muted">
          <span className="absolute top-4 left-4">
            <IconTile icon={icon} tone={tone} size="md" />
          </span>
          {label}
        </dt>
        <dd className="font-heading text-lg leading-snug font-semibold tracking-[-0.01em] tabular-nums [overflow-wrap:anywhere]">
          {value}
        </dd>
        <dd className="text-[0.8125rem] text-foreground-muted">
          {note}
          {part !== undefined && (
            <span
              aria-hidden
              className="mt-2.5 block h-1 overflow-hidden rounded-full bg-surface-muted"
            >
              <span
                className="block h-full rounded-full bg-foreground"
                style={{ width: `${part * 100}%` }}
              />
            </span>
          )}
        </dd>
      </div>
    </AnimateIcon>
  );
}

/** Frame of a plain table (reports, audit log); DataTable has its own. */
export function TableFrame({
  label,
  caption,
  className,
  children,
}: {
  /** Name of the scrolling region. */
  label: string;
  caption?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="table-frame"
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        "min-w-0 overflow-auto rounded-card border border-border/70 bg-background p-1.5",
        className,
      )}
    >
      <table
        className={cn(
          "w-full border-separate border-spacing-0 text-left text-sm whitespace-nowrap",
          "[&_thead_th]:h-10 [&_thead_th]:bg-surface-muted [&_thead_th]:px-4 [&_thead_th]:text-[0.8125rem] [&_thead_th]:font-medium [&_thead_th]:text-foreground-muted",
          "[&_thead_th:first-child]:rounded-l-control [&_thead_th:last-child]:rounded-r-control",
          "[&_td]:h-12 [&_td]:border-border/60 [&_td]:px-4 [&_tbody_tr:hover]:bg-surface-muted/60 [&_tbody_tr:not(:last-child)>td]:border-b",
        )}
      >
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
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
