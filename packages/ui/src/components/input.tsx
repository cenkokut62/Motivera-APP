import type { ComponentProps } from "react";
import { cn } from "../lib";

const base =
  "w-full min-w-0 rounded-control bg-background text-foreground shadow-(--shadow-control) ring-1 ring-border-input ring-inset " +
  "placeholder:text-foreground-muted/70 transition-[box-shadow,background-color] duration-(--duration-micro) " +
  "hover:ring-border-strong/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 " +
  "focus-visible:shadow-[0_0_0_4px_color-mix(in_oklab,var(--ring)_14%,transparent)] " +
  "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70 " +
  "aria-[invalid=true]:ring-danger/70 aria-[invalid=true]:focus-visible:shadow-[0_0_0_4px_color-mix(in_oklab,var(--danger)_14%,transparent)]";

export const controlClass = base;

export function Input({
  className,
  size = "md",
  ...props
}: Omit<ComponentProps<"input">, "size"> & { size?: "md" | "lg" }) {
  return (
    <input
      className={cn(base, size === "lg" ? "h-12 px-4 text-base" : "h-10 px-3.5 text-sm", className)}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(base, "min-h-24 px-3.5 py-2.5 text-sm", className)} {...props} />;
}
