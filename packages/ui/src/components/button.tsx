"use client";

import { AnimateIcon } from "@animate-ui/react/icons";
import { type VariantProps, cva } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap select-none " +
    "transition-[background-color,border-color,color,box-shadow,transform] duration-(--duration-micro) ease-(--ease-enter) " +
    "active:translate-y-px disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-on-primary shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(0_0_0/0.12)] hover:bg-primary-hover",
        secondary:
          "bg-background text-foreground shadow-(--shadow-control) ring-1 ring-border-input ring-inset hover:bg-surface hover:ring-border-strong/40",
        ghost: "text-foreground-muted hover:bg-surface-muted hover:text-foreground",
        danger:
          "bg-danger text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(0_0_0/0.12)] hover:bg-danger/90",
        link: "h-auto px-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-9 px-3 text-[0.8125rem]",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-5 text-base",
        icon: "size-10 [&_svg]:size-5",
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

/** An animated icon inside plays while the pointer is on the button. */
export function Button({ className, variant, size, asChild, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    // Handlers go to AnimateIcon, not to the child: it would call the child's a second time.
    <AnimateIcon
      animateOnHover
      asChild
      className={cn(buttonVariants({ variant, size }), className)}
      {...(props as object)}
    >
      <Comp>{children}</Comp>
    </AnimateIcon>
  );
}
