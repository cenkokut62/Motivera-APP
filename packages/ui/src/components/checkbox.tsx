"use client";

import { Check, Minus } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "@animate-ui/react/primitives/radix-ui/checkbox";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer grid size-[1.125rem] shrink-0 place-items-center rounded-[6px] border border-border-input bg-background shadow-(--shadow-control) " +
          "transition-colors duration-(--duration-micro) hover:border-primary " +
          "disabled:cursor-not-allowed disabled:opacity-50 " +
          "data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-on-primary " +
          "data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-on-primary",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="grid place-items-center">
        {props.checked === "indeterminate" ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
