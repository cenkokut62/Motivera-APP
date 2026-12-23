"use client";

import { AnimateIcon } from "@animate-ui/react/icons";
import { Tabs as TabsPrimitive } from "@animate-ui/react/primitives/radix-ui/tabs";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib";

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "relative flex w-full gap-1 overflow-x-auto rounded-card border border-border bg-surface-muted p-1 [scrollbar-width:none]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  icon,
  marker,
  className,
  children,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger> & {
  icon?: ReactNode;
  /** Small dot after the label (errors, unsaved changes); carry its meaning in `aria-label` text. */
  marker?: ReactNode;
}) {
  return (
    <AnimateIcon animateOnHover asChild>
      <TabsPrimitive.Trigger
        className={cn(
          "flex h-9 shrink-0 items-center gap-2 rounded-control px-3 text-sm whitespace-nowrap text-foreground-muted",
          "transition-colors duration-(--duration-micro) hover:text-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "data-[state=active]:bg-background data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-(--shadow-control)",
          "[&_svg]:size-4 [&_svg]:shrink-0",
          className,
        )}
        {...props}
      >
        {icon}
        {children}
        {marker}
      </TabsPrimitive.Trigger>
    </AnimateIcon>
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn("mt-4 focus-visible:outline-none", className)}
      {...props}
    />
  );
}
