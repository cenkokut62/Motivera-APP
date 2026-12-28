import { IconTile, Illustration, cn, type AnimatedIcon, type IllustrationName } from "@motivera/ui";
import { CircleCheck } from "@motivera/ui/icons";
import type { ReactNode } from "react";

/** A numbered step on a rail: thick line between the icons, tinted title band. */
export function Step({
  no,
  icon,
  title,
  note,
  last,
  children,
}: {
  no: number;
  icon: AnimatedIcon;
  title: string;
  note: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex gap-4">
      <div aria-hidden className="hidden flex-col items-center sm:flex">
        <IconTile icon={icon} tone="accent" size="md" />
        {!last && <span className="mt-2 w-0.5 flex-1 rounded-full bg-primary/30" />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5 pb-8">
        <div className="rounded-card bg-surface-muted px-4 py-3">
          <h2 className="font-heading text-lg font-semibold">
            {no}. {title}
          </h2>
          <p className="text-sm text-foreground-muted">{note}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

export interface BandFact {
  icon: AnimatedIcon;
  label: string;
  value: string;
  note: string;
}

/** The summary at the top: a title beside its drawing, then the facts in one strip. */
export function Band({
  art,
  title,
  note,
  facts,
  action,
}: {
  art: IllustrationName;
  title: string;
  note: string;
  facts: BandFact[];
  action?: ReactNode;
}) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-shell bg-surface-muted">
      <div className="flex flex-wrap items-center gap-6 px-6 py-5">
        <Illustration name={art} className="hidden w-44 md:block" />
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="font-heading text-2xl font-semibold tracking-[-0.02em] text-balance">
            {title}
          </h2>
          <p className="text-sm text-foreground-muted">{note}</p>
        </div>
        {action}
      </div>
      {facts.length > 0 && (
        <dl className="grid gap-0.5 border-t-2 border-background bg-background [grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
          {facts.map((f) => (
            <div key={f.label} className="flex items-center gap-3 bg-surface-muted px-5 py-4">
              <IconTile icon={f.icon} tone="accent" size="md" />
              <div className="min-w-0">
                <dt className="text-xs text-foreground-muted">{f.label}</dt>
                <dd className="font-heading text-lg leading-tight font-semibold">{f.value}</dd>
                <dd className="text-xs text-foreground-muted">{f.note}</dd>
              </div>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** One of a few big options (role="radio"; wrap in a radiogroup). */
export function Choice({
  checked,
  onSelect,
  icon,
  title,
  disabled,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: AnimatedIcon;
  title: ReactNode;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-card border-2 p-4 text-left focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-surface-muted",
        checked ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      <span className="flex items-center gap-3">
        <IconTile icon={icon} tone={checked ? "accent" : "neutral"} size="md" />
        <span className="min-w-0 flex-1 font-heading text-base font-semibold">{title}</span>
        {checked && <CircleCheck aria-hidden className="size-5 text-primary" />}
      </span>
      {children}
    </button>
  );
}
