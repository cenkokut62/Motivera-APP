"use client";

// Tabs with a sliding highlight, after animate-ui's Tabs (MIT, animate-ui.com), drawn with our tokens.
// Radix Tabs gives roles, arrow-key navigation and focus; motion only moves the highlight.
import { MotionConfig, motion } from "motion/react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { type ComponentProps, type ReactNode, createContext, useContext, useId } from "react";
import { cn } from "../lib";

const TabsContext = createContext<{ value?: string; layoutId: string }>({ layoutId: "tab" });

export function Tabs({ value, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  const layoutId = useId();
  return (
    <TabsContext.Provider value={{ value, layoutId }}>
      {/* Reduced motion: the highlight jumps instead of sliding. */}
      <MotionConfig reducedMotion="user">
        <TabsPrimitive.Root value={value} {...props} />
      </MotionConfig>
    </TabsContext.Provider>
  );
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "flex w-full gap-1 overflow-x-auto rounded-card border border-border bg-surface-muted p-1 [scrollbar-width:none]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  value,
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
  const { value: active, layoutId } = useContext(TabsContext);
  return (
    <TabsPrimitive.Trigger
      value={value}
      className={cn(
        "relative flex h-9 shrink-0 items-center gap-2 rounded-control px-3 text-sm whitespace-nowrap text-foreground-muted",
        "transition-colors duration-(--duration-micro) hover:text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "data-[state=active]:font-medium data-[state=active]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {active === value && (
        <motion.span
          layoutId={layoutId}
          aria-hidden
          className="absolute inset-0 rounded-control bg-background shadow-[0_1px_2px_rgb(6_18_60/0.08)] ring-1 ring-border"
          transition={{ type: "spring", stiffness: 520, damping: 40 }}
        />
      )}
      <span className="relative flex items-center gap-2">
        {icon}
        {children}
        {marker}
      </span>
    </TabsPrimitive.Trigger>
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
