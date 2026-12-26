"use client";
import { createContext, type ReactNode, useContext, useState } from "react";
import { cn, initials } from "../lib";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const tones: Record<BadgeTone, string> = {
  neutral: "border-border bg-surface text-foreground",
  accent: "border-transparent bg-accent-soft text-on-accent-soft",
  success: "border-success/25 bg-success/[0.08] text-success",
  warning: "border-warning/30 bg-warning/[0.08] text-warning",
  danger: "border-danger/25 bg-danger/[0.07] text-danger",
};

/** Status and label chip. Status tones always carry a text label, never colour alone (MASTER §2). */
export function Badge({
  tone = "neutral",
  dot,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

// Avatar colour tokens (MASTER §7); picked from the person's id so it never changes.
const AVATAR_COLOURS = 6;

/** Photo URL of a person by id (or by name where only a name is known); given by each app. */
export const PhotoContext = createContext<(id: string) => string | undefined>(() => undefined);

export function Avatar({
  name,
  id,
  size = 32,
  src,
  square,
}: {
  /** A portrait with soft corners instead of a circle. */
  square?: boolean;
  name: string;
  id: string;
  size?: number;
  /** Photo URL; initials on the colour token when missing. */
  src?: string;
}) {
  const found = useContext(PhotoContext)(id);
  const url = src ?? found;
  // A signed link runs out after an hour: the initials take its place.
  const [broken, setBroken] = useState<string>();
  if (url && url !== broken)
    return (
      <img
        src={url}
        onError={() => setBroken(url)}
        alt=""
        width={size}
        height={size}
        className={cn(
          "shrink-0 object-cover ring-2 ring-background",
          square ? "rounded-card" : "rounded-full",
        )}
        style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }}
      />
    );
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center font-medium text-white ring-2 ring-background",
        square ? "rounded-card" : "rounded-full",
      )}
      style={{
        width: `${size / 16}rem`,
        height: `${size / 16}rem`,
        fontSize: `${(size * 0.38) / 16}rem`,
        background: `var(--avatar-${(hash % AVATAR_COLOURS) + 1})`,
      }}
    >
      {initials(name)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-border bg-surface px-1 font-mono text-[0.6875rem] text-foreground-muted">
      {children}
    </kbd>
  );
}
