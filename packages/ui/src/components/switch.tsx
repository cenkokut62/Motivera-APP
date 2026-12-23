"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "peer inline-flex h-[1.375rem] w-[2.375rem] shrink-0 items-center rounded-full bg-border-input p-0.5 " +
          "transition-colors duration-(--duration-micro) disabled:cursor-not-allowed disabled:opacity-50 " +
          "data-[state=checked]:bg-primary",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={
          "block size-[1.125rem] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.2)] " +
          "transition-transform duration-(--duration-micro) ease-(--ease-enter) data-[state=checked]:translate-x-4"
        }
      />
    </SwitchPrimitive.Root>
  );
}
