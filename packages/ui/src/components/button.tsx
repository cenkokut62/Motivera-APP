"use client";

import { type VariantProps, cva } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap select-none " +
    "transition-[background-color,border-color,color,box-shadow,transform] duration-(--duration-micro) ease-(--ease-enter) " +
    "active:translate-y-px disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-on-primary shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(60_43_135/0.25),0_4px_12px_-4px_rgb(105_86_229/0.45)] hover:bg-primary-hover",
        secondary:
          "bg-background text-foreground shadow-(--shadow-control) ring-1 ring-border-input ring-inset hover:bg-surface hover:ring-border-strong/40",
        ghost: "text-foreground-muted hover:bg-surface-muted hover:text-foreground",
        danger:
          "bg-danger text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(180_35_24/0.25)] hover:bg-danger/90",
        link: "h-auto px-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-9 px-3 text-[13px]",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-5 text-base",
        icon: "size-10",
        "icon-sm": "size-8 rounded-[8px]",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  /** Render the child (e.g. a router Link) with button styles. */
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
