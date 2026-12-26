"use client";
import { t } from "../i18n";

// The animate-ui Sidebar (animate-ui.com/docs/primitives/base-ui/sidebar, Radix edition, MIT + Commons Clause),
// only the parts the panels use, on our tokens. The gliding highlight and the collapse motion come from the
// primitive, which finds the rows by their data-sidebar attributes: keep those names.
import * as SidebarPrimitive from "@animate-ui/react/primitives/sidebar";
import { PanelLeftClose, PanelLeftOpen } from "../icons";
import { AnimateIcon } from "@animate-ui/react/icons";
import { Slot } from "radix-ui";
import {
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { cn } from "../lib";
import { Button } from "./button";
import { Tooltip } from "./popover";

export const useSidebar = SidebarPrimitive.useSidebar;

export function SidebarProvider({ className, ...props }: ComponentProps<"div">) {
  // Tablets start with the icon rail, wider screens with the full menu.
  const [open, setOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  // The primitive writes a cookie nobody reads here, and the cookie policy lists every key we store.
  useEffect(() => {
    document.cookie = "sidebar_state=; path=/; max-age=0";
  }, [open]);
  return (
    <SidebarPrimitive.Provider
      data-slot="sidebar-wrapper"
      open={open}
      onOpenChange={setOpen}
      style={{ "--sidebar-width": "16.5rem", "--sidebar-width-icon": "4rem" } as CSSProperties}
      className={cn("group/sidebar-wrapper", className)}
      {...props}
    />
  );
}

/** Desktop: full menu or icon rail. Phones: the same content in the sheet of the app shell. */
export function Sidebar({ children }: { children: ReactNode }) {
  const { state } = useSidebar();
  return (
    <div
      className="group peer hidden text-foreground md:block"
      data-state={state}
      data-collapsible={state === "collapsed" ? "icon" : ""}
      data-side="left"
      data-slot="sidebar"
    >
      <SidebarPrimitive.Gap
        data-slot="sidebar-gap"
        className="relative w-(--sidebar-width) group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
      />
      <SidebarPrimitive.Container
        data-slot="sidebar-container"
        data-side="left"
        className="fixed inset-y-0 left-0 z-10 hidden h-dvh w-(--sidebar-width) group-data-[collapsible=icon]:w-(--sidebar-width-icon) md:flex"
      >
        <SidebarBody>{children}</SidebarBody>
        <SidebarRail />
      </SidebarPrimitive.Container>
    </div>
  );
}

/** The rows in here share one gliding highlight. */
export function SidebarBody({ children }: { children: ReactNode }) {
  return (
    <SidebarPrimitive.Highlight
      data-sidebar="sidebar"
      data-slot="sidebar-inner"
      className="flex size-full flex-col"
    >
      {children}
    </SidebarPrimitive.Highlight>
  );
}

export function SidebarTrigger({ className }: { className?: string }) {
  const { toggleSidebar, open } = useSidebar();
  return (
    <Button
      data-sidebar="trigger"
      variant="ghost"
      size="icon"
      aria-label={open ? t("Menüyü daralt") : t("Menüyü genişlet")}
      title={open ? t("Menüyü daralt (⌘B)") : t("Menüyü genişlet (⌘B)")}
      onClick={toggleSidebar}
      className={className}
    >
      <SidebarPrimitive.TriggerIcon open={<PanelLeftClose />} closed={<PanelLeftOpen />} />
    </Button>
  );
}

/** The edge of the menu is a handle too; the button in the top bar does the same for the keyboard. */
function SidebarRail() {
  const { toggleSidebar, open } = useSidebar();
  return (
    <button
      type="button"
      data-sidebar="rail"
      tabIndex={-1}
      aria-hidden
      onClick={toggleSidebar}
      className={cn(
        "absolute inset-y-0 -right-2 z-20 hidden w-4 after:absolute after:inset-y-6 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:rounded-full hover:after:bg-border-strong/40 sm:flex",
        open ? "cursor-w-resize" : "cursor-e-resize",
      )}
    />
  );
}

const part = (slot: string, className: string) =>
  function SidebarPart({ className: extra, ...props }: ComponentProps<"div">) {
    return (
      <div
        data-slot={`sidebar-${slot}`}
        data-sidebar={slot}
        className={cn(className, extra)}
        {...props}
      />
    );
  };

export const SidebarHeader = part("header", "flex flex-col gap-2 p-3");
export const SidebarFooter = part("footer", "flex flex-col gap-2 p-3");
export const SidebarGroup = part("group", "relative flex w-full min-w-0 flex-col px-3 py-1");
export const SidebarGroupLabel = part(
  "group-label",
  "flex h-8 shrink-0 items-center px-2.5 text-xs text-foreground-muted group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0",
);

export function SidebarMenu({ className, ...props }: ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

export function SidebarMenuItem({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  );
}

const row =
  "flex w-full min-w-0 items-center overflow-hidden rounded-[0.6875rem] text-left text-sm focus-visible:-outline-offset-2 [&_svg]:shrink-0";
const paint = (active: boolean) =>
  active
    ? // Dark: a tint and an edge line instead of the solid violet, which glares there.
      "bg-primary font-medium text-on-primary focus-visible:-outline-offset-4 focus-visible:outline-on-primary dark:bg-primary/15 dark:text-foreground dark:shadow-[inset_3px_0_0_var(--primary)] dark:focus-visible:outline-primary"
    : "hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] data-[state=open]:data-[slot=dropdown-menu-trigger]:bg-foreground/[0.06]";

export function SidebarMenuButton({
  asChild,
  isActive = false,
  size = "default",
  tooltip,
  className,
  children,
  ...props
}: ComponentProps<"button"> & {
  asChild?: boolean;
  isActive?: boolean;
  /** lg: firm and account blocks. */
  size?: "default" | "lg";
  /** Name shown beside the icon rail. */
  tooltip: string;
}) {
  const Comp = asChild ? Slot.Root : "button";
  const { isMobile, state } = useSidebar();
  const button = (
    // Handlers go to AnimateIcon, not to the child: it would call the child's a second time.
    <AnimateIcon
      animateOnHover
      asChild
      data-slot="sidebar-menu-button"
      data-sidebar="menu-button"
      data-size={size}
      data-active={isActive}
      className={cn(
        row,
        "transition-[width,height,padding] group-data-[collapsible=icon]:size-10! [&>span:last-child]:truncate",
        size === "lg"
          ? "h-13 gap-2.5 p-1.5 group-data-[collapsible=icon]:p-0.5!"
          : "h-10 gap-3 p-2.5 [&_svg]:size-5",
        paint(isActive),
        className,
      )}
      {...(props as object)}
    >
      <Comp>{children}</Comp>
    </AnimateIcon>
  );
  return state === "collapsed" && !isMobile ? (
    <Tooltip content={tooltip} side="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
}

export function SidebarMenuSub({ className, ...props }: ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={cn(
        "ml-5 flex min-w-0 flex-col gap-0.5 border-l border-foreground/12 py-1 pl-2.5 group-data-[collapsible=icon]:hidden",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarMenuSubItem({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-sub-item"
      data-sidebar="menu-sub-item"
      className={cn("group/menu-sub-item relative", className)}
      {...props}
    />
  );
}

/** Its child is the app's router link. */
export function SidebarMenuSubButton({
  isActive = false,
  className,
  children,
  ...props
}: ComponentProps<"a"> & { isActive?: boolean }) {
  return (
    <AnimateIcon
      animateOnHover
      asChild
      data-slot="sidebar-menu-sub-button"
      data-sidebar="menu-sub-button"
      data-active={isActive}
      className={cn(
        row,
        "h-9 gap-2.5 px-2.5 group-data-[collapsible=icon]:hidden [&>span:last-child]:truncate [&_svg]:size-[1.125rem]",
        paint(isActive),
        className,
      )}
      {...(props as object)}
    >
      <Slot.Root>{children}</Slot.Root>
    </AnimateIcon>
  );
}
