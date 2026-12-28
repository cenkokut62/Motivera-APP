import { cn } from "../lib";

/** A bank's monogram, standing in for its logo. Decorative: the bank's name is always written beside it. */
export function BankMark({ short, className }: { short?: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface font-heading text-sm font-semibold text-foreground",
        className,
      )}
    >
      {short ?? "?"}
    </span>
  );
}
