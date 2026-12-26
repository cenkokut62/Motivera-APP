"use client";

import { Check } from "../icons";
import { AnimateIcon } from "@animate-ui/react/icons";
import { DropdownMenu as Menu } from "@animate-ui/react/primitives/radix-ui/dropdown-menu";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;

const panel =
  "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-x-hidden overflow-y-auto rounded-card border border-border bg-background p-1 text-foreground shadow-(--shadow-pop)";

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content sideOffset={sideOffset} className={cn(panel, className)} {...props} />
    </Menu.Portal>
  );
}

const item =
  "relative flex h-9 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 text-sm outline-none select-none " +
  "data-[disabled]:opacity-50 data-[highlighted]:bg-surface-muted [&_svg]:size-[1.125rem] [&_svg]:shrink-0 [&_svg]:text-foreground-muted";

export function DropdownMenuItem({
  className,
  tone,
  ...props
}: ComponentProps<typeof Menu.Item> & { tone?: "danger" }) {
  return (
    <AnimateIcon animateOnHover asChild>
      <Menu.Item
        className={cn(
          item,
          tone === "danger" &&
            "text-danger data-[highlighted]:bg-danger/[0.07] [&_svg]:text-danger",
          className,
        )}
        {...props}
      />
    </AnimateIcon>
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem className={cn(item, "pl-8", className)} {...props}>
      <Menu.ItemIndicator className="absolute left-2.5">
        <Check className="text-primary!" />
      </Menu.ItemIndicator>
      {children}
    </Menu.CheckboxItem>
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn("px-2.5 pt-2 pb-1 text-xs font-medium text-foreground-muted", className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}
