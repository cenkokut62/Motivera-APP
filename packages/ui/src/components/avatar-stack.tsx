"use client";
import { t } from "../i18n";
import { AvatarGroup, AvatarGroupTooltip } from "@animate-ui/react/primitives/avatar-group";
import { useReducedMotion } from "motion/react";
import { cn } from "../lib";
import { Avatar } from "./badge";

export interface StackPerson {
  id: string;
  name: string;
  src?: string;
}

/** Several people at once: overlapping photos that lift and say their name, then how many more. */
export function AvatarStack({
  people,
  max = 4,
  size = 28,
  className,
}: {
  people: StackPerson[];
  max?: number;
  size?: number;
  className?: string;
}) {
  const still = useReducedMotion();
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  const names = people.slice(0, 10).map((p) => p.name);
  const text =
    names.join(", ") +
    (people.length > 10 ? ` ${t("ve {count} kişi daha", { count: people.length - 10 })}` : "");
  return (
    <span className={cn("inline-flex items-center", className)}>
      <span className="sr-only">{text}</span>
      <AvatarGroup
        aria-hidden
        side="top"
        sideOffset={6}
        translate={still ? 0 : "-18%"}
        className="[&>*+*]:-ml-2"
      >
        {shown.map((p) => (
          <span key={p.id} className="flex rounded-full">
            <Avatar name={p.name} id={p.id} size={size} src={p.src} />
            <AvatarGroupTooltip className="z-50 rounded-control bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-background">
              {p.name}
            </AvatarGroupTooltip>
          </span>
        ))}
      </AvatarGroup>
      {more > 0 && (
        <span aria-hidden className="ml-1.5 text-xs text-foreground-muted tabular-nums">
          +{more}
        </span>
      )}
    </span>
  );
}
