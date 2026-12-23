"use client";

import { Popover as P } from "@animate-ui/react/primitives/radix-ui/popover";
import { Tooltip as T } from "@animate-ui/react/primitives/radix-ui/tooltip";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib";

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverAnchor = P.Anchor;

export function PopoverContent({
  className,
  align = "start",
  sideOffset = 6,
  ...props
}: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 rounded-card border border-border bg-background text-foreground shadow-(--shadow-pop) outline-none",
          className,
        )}
        {...props}
      />
    </P.Portal>
  );
}

export const TooltipProvider = T.Provider;

/** Short hint on hover/focus. Never the only place a meaning lives. */
export function Tooltip({
  content,
  side = "top",
  children,
}: {
  content: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
}) {
  return (
    <T.Root delayDuration={300}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={8}
          className="z-50 max-w-64 rounded-[6px] bg-foreground px-2.5 py-1.5 text-xs text-background shadow-(--shadow-pop)"
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
