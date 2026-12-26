"use client";

import { AnimateIcon } from "@animate-ui/react/icons";
import { type VariantProps, cva } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap select-none " +
    "transition-[background-color,border-color,color,box-shadow,transform] duration-(--duration-micro) ease-(--ease-enter) " +
    "active:translate-y-px disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Flat and light, like the open sections around them (MASTER §8).
        primary: "bg-primary text-on-primary hover:bg-primary-hover",
        secondary:
          "text-foreground ring-1 ring-border ring-inset hover:bg-surface-muted hover:ring-border-input",
        ghost: "text-foreground-muted hover:bg-surface-muted hover:text-foreground",
        danger: "bg-danger text-white hover:bg-danger/90",
        link: "h-auto px-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-9 px-3.5 text-[0.8125rem]",
        md: "h-10 px-5 text-sm",
        lg: "h-12 px-6 text-base",
        icon: "size-10 [&_svg]:size-5",
        "icon-sm": "size-8",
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
