"use client";

import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { type ReactNode, useState } from "react";
import { cn } from "../lib";
import { Button } from "./button";
import { Illustration, type IllustrationName } from "./empty-state";
import { Tooltip } from "./popover";

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  /** Render function so the app's router link (with active state) stays in the app. */
  render: (props: {
    className: (active: boolean) => string;
    children: ReactNode;
    onNavigate: () => void;
  }) => ReactNode;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export interface Workspace {
  name: string;
  detail: string;
  /** Signed URL of the firm's logo. */
  logo?: string;
}

const card = "rounded-shell bg-background shadow-(--shadow-shell) ring-1 ring-border/70";

function itemClass(collapsed: boolean) {
  return (active: boolean) =>
    cn(
      "flex h-10 items-center gap-3 rounded-[12px] text-sm transition-colors duration-(--duration-micro) [&_svg]:size-[18px] [&_svg]:shrink-0",
      collapsed ? "justify-center px-0" : "px-3",
      active
        ? "bg-accent-soft font-semibold text-on-accent-soft [&_svg]:text-primary"
        : "text-foreground-muted hover:bg-surface-muted hover:text-foreground",
    );
}

function WorkspaceMark({ name, logo }: { name: string; logo?: string }) {
  if (logo)
    return (
      <img
        src={logo}
        alt=""
        className="size-9 shrink-0 rounded-[11px] bg-white object-contain p-1 ring-1 ring-border"
      />
    );
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-(image:--brand-gradient) font-heading text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]"
    >
      {name.charAt(0).toLocaleUpperCase("tr-TR")}
    </span>
  );
}

function Sidebar({
  brand,
  mark,
  workspace,
  groups,
  footer = [],
  collapsed,
  onNavigate,
  bottom,
}: {
  brand: ReactNode;
  mark: ReactNode;
  workspace: Workspace;
  groups: NavGroup[];
  footer?: NavItem[];
  collapsed: boolean;
  onNavigate: () => void;
  bottom?: ReactNode;
}) {
  const cls = itemClass(collapsed);
  const renderItem = (item: NavItem) => {
    const link = item.render({
      className: cls,
      onNavigate,
      children: (
        <>
          {item.icon}
          <span className={cn("truncate", collapsed && "sr-only")}>{item.label}</span>
        </>
      ),
    });
    return collapsed ? (
      // Wrapper: Slot would merge into the router link's className function.
      <Tooltip key={item.key} content={item.label} side="right">
        <div>{link}</div>
      </Tooltip>
    ) : (
      <div key={item.key}>{link}</div>
    );
  };
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 shrink-0 items-center", collapsed ? "justify-center" : "px-5")}>
        {collapsed ? mark : brand}
      </div>

      <div className={cn("px-3 pb-2", collapsed && "flex justify-center")}>
        {collapsed ? (
          <Tooltip content={workspace.name} side="right">
            <span tabIndex={0} className="rounded-[11px]">
              <WorkspaceMark name={workspace.name} logo={workspace.logo} />
            </span>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-3 rounded-[14px] bg-surface-muted/70 p-2">
            <WorkspaceMark name={workspace.name} logo={workspace.logo} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold">{workspace.name}</span>
              <span className="truncate text-xs text-foreground-muted">{workspace.detail}</span>
            </span>
          </div>
        )}
      </div>

      <nav aria-label="Ana menü" className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-3">
        {groups.map((g, i) => (
          <div key={g.label ?? i} className="flex flex-col gap-1">
            {g.label &&
              (collapsed ? (
                <span aria-hidden className="mx-auto mb-1 h-px w-6 bg-border" />
              ) : (
                <p className="px-3 pb-1 text-[11px] font-medium tracking-[0.06em] text-foreground-muted/80 uppercase">
                  {g.label}
                </p>
              ))}
            {g.items.map(renderItem)}
          </div>
        ))}
      </nav>

      {(footer.length > 0 || bottom) && (
        <div className="flex shrink-0 flex-col gap-1 border-t border-border/70 p-3">
          {footer.length > 0 && (
            <nav aria-label="Hesap" className="flex flex-col gap-1">
              {footer.map(renderItem)}
            </nav>
          )}
          {bottom}
        </div>
      )}
    </div>
  );
}

/**
 * Panel frame (MASTER §1): a floating, rounded sidebar and top bar on the canvas, never full-bleed
 * frames. Desktop sidebar collapses to icons; below lg it opens as an inset sheet.
 */
export function AppShell({
  brand,
  mark,
  workspace,
  groups,
  footer,
  topbar,
  actions,
  children,
}: {
  /** Full logo for the expanded sidebar and the mobile sheet. */
  brand: ReactNode;
  /** Emblem for the collapsed sidebar and the mobile top bar. */
  mark: ReactNode;
  workspace: Workspace;
  groups: NavGroup[];
  /** Bottom of the sidebar, above "Menüyü daralt": the person's own pages (Profilim, …). */
  footer?: NavItem[];
  /** Left side of the top bar: where the user is (breadcrumb). */
  topbar: ReactNode;
  /** Right side of the top bar: user menu. */
  actions: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-dvh bg-canvas lg:flex">
      <aside
        className={cn(
          card,
          "sticky top-3 m-3 mr-0 hidden h-[calc(100dvh-1.5rem)] shrink-0 overflow-hidden transition-[width] duration-(--duration-panel) ease-(--ease-enter) lg:block",
          collapsed ? "w-[76px]" : "w-[260px]",
        )}
      >
        <Sidebar
          brand={brand}
          mark={mark}
          workspace={workspace}
          groups={groups}
          footer={footer}
          collapsed={collapsed}
          onNavigate={() => {}}
          bottom={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
              className={cn(
                "w-full text-foreground-muted",
                collapsed ? "justify-center px-0" : "justify-start",
              )}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              {!collapsed && "Menüyü daralt"}
            </Button>
          }
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <D.Root open={open} onOpenChange={setOpen}>
          <header
            className={cn(
              card,
              "sticky top-3 z-30 mx-3 mt-3 flex h-16 items-center gap-2 bg-background/85 px-3 backdrop-blur-md sm:gap-3 sm:px-4",
            )}
          >
            <D.Trigger asChild>
              <Button variant="ghost" size="icon" aria-label="Menüyü aç" className="lg:hidden">
                <Menu />
              </Button>
            </D.Trigger>
            <span className="lg:hidden">{mark}</span>
            <div className="hidden min-w-0 flex-1 sm:block">{topbar}</div>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">{actions}</div>
          </header>
          <D.Portal>
            <D.Overlay className="mv-fade fixed inset-0 z-40 bg-[rgb(6_18_60/0.35)] backdrop-blur-[2px] lg:hidden" />
            <D.Content
              className={cn(
                card,
                "mv-sheet fixed inset-y-3 left-3 z-50 w-[min(300px,calc(100vw-1.5rem))] lg:hidden",
              )}
            >
              <D.Title className="sr-only">Menü</D.Title>
              <D.Description className="sr-only">Panel bölümleri</D.Description>
              <D.Close asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Menüyü kapat"
                  className="absolute top-4 right-3"
                >
                  <X />
                </Button>
              </D.Close>
              <Sidebar
                brand={brand}
                mark={mark}
                workspace={workspace}
                groups={groups}
                footer={footer}
                collapsed={false}
                onNavigate={() => setOpen(false)}
              />
            </D.Content>
          </D.Portal>
        </D.Root>

        <main id="icerik" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Where the user is: "Yönetim / Yetkililer". Last item is the current page. */
export function Breadcrumb({ items }: { items: string[] }) {
  return (
    <nav aria-label="Konum">
      <ol className="flex items-center gap-1.5 text-sm">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={it} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && (
                <span aria-hidden className="text-border-strong/60">
                  /
                </span>
              )}
              <span
                aria-current={last ? "page" : undefined}
                className={cn(
                  "truncate",
                  last ? "font-medium text-foreground" : "text-foreground-muted",
                )}
              >
                {it}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Page frame: title row with summary and actions, then content. One primary action at most. */
export function Page({
  title,
  description,
  actions,
  illustration,
  children,
  width = "wide",
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Start pages only: the heading becomes a welcome card with this drawing (MASTER §7). */
  illustration?: IllustrationName;
  children: ReactNode;
  width?: "wide" | "narrow";
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-6 px-4 pt-7 pb-10 sm:px-6 lg:px-8 lg:pt-9",
        width === "wide" ? "max-w-[1440px]" : "max-w-5xl",
      )}
    >
      <div
        className={cn(
          "flex justify-between gap-x-6 gap-y-4",
          illustration
            ? "items-center rounded-shell border border-border bg-background px-5 py-4 shadow-shell sm:px-8"
            : "flex-wrap items-end",
        )}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="font-heading text-[26px] leading-tight font-semibold tracking-[-0.02em] sm:text-[30px]">
            {title}
          </h1>
          {description && (
            <p className="max-w-2xl text-sm leading-relaxed text-foreground-muted">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {illustration && (
          <Illustration name={illustration} className="hidden w-52 shrink-0 sm:block" />
        )}
      </div>
      {children}
    </div>
  );
}
