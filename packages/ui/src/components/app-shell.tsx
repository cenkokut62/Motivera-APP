"use client";

import { ChevronRight, ChevronsUpDown, Menu, PanelLeft, X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib";
import { Avatar } from "./badge";
import { Button } from "./button";
import { Illustration, type IllustrationName } from "./empty-state";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./menu";
import { Tooltip } from "./popover";

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  /** Accordion the page sits in. A group with one visible page is shown as that page. */
  group?: string;
  /** Render function so the app's router link (with active state) stays in the app. */
  render: (props: { className: (active: boolean) => string; children: ReactNode }) => ReactNode;
}

export interface Workspace {
  name: string;
  detail: string;
  /** Signed URL of the firm's logo. */
  logo?: string;
  /** DropdownMenuItems; without them the block is plain text. */
  menu?: ReactNode;
}

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  /** DropdownMenuItems. */
  menu: ReactNode;
}

// The menu clips its edges, so the focus ring lies inside the row.
const row =
  "relative flex w-full items-center gap-3 overflow-hidden rounded-[11px] px-[13px] text-left text-sm whitespace-nowrap focus-visible:-outline-offset-2 [&>svg]:size-[18px] [&>svg]:shrink-0";
const linkClass = (sub: boolean) => (active: boolean) =>
  cn(
    row,
    sub ? "h-9" : "h-10",
    active
      ? "bg-primary font-medium text-on-primary shadow-(--shadow-control) focus-visible:-outline-offset-4 focus-visible:outline-on-primary"
      : "text-foreground",
  );
const blockClass =
  "flex w-full items-center gap-2.5 overflow-hidden rounded-[13px] p-1.5 text-left whitespace-nowrap";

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

function TwoLines({ title, detail, hidden }: { title: string; detail: string; hidden: boolean }) {
  return (
    <span className={cn("flex min-w-0 flex-1 flex-col leading-snug", hidden && "sr-only")}>
      <span className="truncate text-sm font-semibold">{title}</span>
      <span className="truncate text-xs text-foreground-muted">{detail}</span>
    </span>
  );
}

/** Firm at the top and person at the bottom of the sidebar: a button that opens a menu. */
function BlockMenu({
  title,
  side,
  menu,
  children,
}: {
  title?: string;
  side: "top" | "bottom";
  menu: ReactNode;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title={title}
        className={cn(
          blockClass,
          "transition-colors duration-(--duration-micro) hover:bg-foreground/[0.07] data-[state=open]:bg-foreground/[0.07]",
        )}
      >
        {children}
        {!title && <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-foreground-muted" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start" className="w-60">
        {menu}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Ungrouped pages and groups, in the order the pages come. */
function sections(items: NavItem[]) {
  const out: { group?: string; items: NavItem[] }[] = [];
  for (const it of items) {
    const known = it.group && out.find((s) => s.group === it.group);
    if (known) known.items.push(it);
    else out.push({ group: it.group, items: [it] });
  }
  return out;
}

function Sidebar({
  brand,
  mark,
  workspace,
  items,
  groupIcons,
  activeKey,
  user,
  collapsed = false,
  onExpand,
  onNavigate,
}: {
  brand: ReactNode;
  mark: ReactNode;
  workspace: Workspace;
  items: NavItem[];
  groupIcons: Record<string, ReactNode>;
  activeKey?: string;
  user?: ShellUser;
  collapsed?: boolean;
  onExpand?: () => void;
  onNavigate?: () => void;
}) {
  const id = useId();
  const activeGroup = items.find((i) => i.key === activeKey)?.group;
  const [open, setOpen] = useState(activeGroup);
  // A page reached from anywhere shows its own group.
  useEffect(() => setOpen(activeGroup), [activeKey, activeGroup]);

  const nav = useRef<HTMLElement>(null);
  // After the group has finished opening: on a short screen the current page may lie below the fold.
  useEffect(() => {
    const t = setTimeout(
      () => nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }),
      250,
    );
    return () => clearTimeout(t);
  }, [activeKey]);

  // One highlight glides between the rows; rows below it stay plain elements.
  const glide = useRef<HTMLSpanElement>(null);
  const moveGlide = (target: EventTarget | null) => {
    const el = glide.current;
    if (!el) return;
    const to = target instanceof Element ? target.closest<HTMLElement>("nav a, nav button") : null;
    if (!to) {
      el.style.opacity = "0";
      return;
    }
    const list = el.parentElement!;
    const from = list.getBoundingClientRect();
    const box = to.getBoundingClientRect();
    // Coming from outside the menu it appears in place instead of flying in.
    el.style.transitionProperty = el.style.opacity === "1" ? "" : "opacity";
    el.style.transform = `translate(${box.left - from.left}px, ${box.top - from.top + list.scrollTop}px)`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    el.style.opacity = "1";
  };

  const hint = (label: string, row: ReactNode) =>
    collapsed ? (
      // Wrapper: Slot would merge into the router link's className function.
      <Tooltip content={label} side="right">
        <div>{row}</div>
      </Tooltip>
    ) : (
      row
    );
  const link = (item: NavItem, sub: boolean) =>
    item.render({
      className: linkClass(sub),
      children: (
        <>
          {item.icon}
          <span className={cn("truncate", collapsed && "sr-only")}>{item.label}</span>
        </>
      ),
    });

  return (
    // Links in the two menus are portalled, but their clicks still bubble through React to here.
    <div
      className="flex h-full flex-col gap-1.5 px-2.5 pb-2.5"
      onClick={(e) => (e.target as Element).closest("a") && onNavigate?.()}
    >
      <div className="flex h-15 shrink-0 items-center px-2">{collapsed ? mark : brand}</div>

      {workspace.menu ? (
        <BlockMenu
          title={collapsed ? workspace.name : undefined}
          side="bottom"
          menu={workspace.menu}
        >
          <WorkspaceMark name={workspace.name} logo={workspace.logo} />
          <TwoLines title={workspace.name} detail={workspace.detail} hidden={collapsed} />
        </BlockMenu>
      ) : (
        <div className={blockClass} title={collapsed ? workspace.name : undefined}>
          <WorkspaceMark name={workspace.name} logo={workspace.logo} />
          <TwoLines title={workspace.name} detail={workspace.detail} hidden={collapsed} />
        </div>
      )}

      <nav
        ref={nav}
        aria-label="Ana menü"
        className="relative flex flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto py-1 [scrollbar-width:thin] *:shrink-0"
        onPointerOver={(e) => moveGlide(e.target)}
        onPointerLeave={() => moveGlide(null)}
        onFocus={(e) => e.target.matches(":focus-visible") && moveGlide(e.target)}
        onBlur={() => moveGlide(null)}
      >
        <span
          ref={glide}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-[11px] bg-foreground/[0.07] opacity-0 transition-[transform,width,height,opacity] duration-(--duration-panel) ease-(--ease-enter)"
        />
        {sections(items).map(({ group, items: pages }) => {
          if (!group || pages.length === 1)
            return <div key={pages[0]!.key}>{hint(pages[0]!.label, link(pages[0]!, false))}</div>;
          const expanded = !collapsed && open === group;
          const here = group === activeGroup;
          const panelId = `${id}-${pages[0]!.key}`;
          return (
            <div key={group}>
              {hint(
                group,
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => {
                    // The rows are about to move or grow under it.
                    moveGlide(null);
                    if (collapsed) onExpand?.();
                    setOpen(expanded ? undefined : group);
                  }}
                  className={cn(
                    row,
                    "h-10",
                    here && "font-semibold [&>svg:first-child]:text-primary",
                    here && collapsed && "bg-accent-soft",
                  )}
                >
                  {groupIcons[group]}
                  <span className={cn("flex-1 truncate", collapsed && "sr-only")}>{group}</span>
                  {!collapsed && (
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        "size-4! text-foreground-muted transition-transform duration-(--duration-panel)",
                        expanded && "rotate-90",
                      )}
                    />
                  )}
                </button>,
              )}
              {/* visibility keeps closed pages out of the tab order and the accessibility tree. */}
              <div
                id={panelId}
                className={cn(
                  "grid transition-[grid-template-rows,visibility] duration-(--duration-panel) ease-(--ease-enter)",
                  expanded ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
                )}
              >
                <ul className="ml-[21px] flex min-h-0 flex-col gap-0.5 overflow-hidden border-l border-foreground/15 pl-2">
                  {pages.map((p) => (
                    <li key={p.key} className="first:pt-0.5">
                      {link(p, true)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </nav>

      {user && (
        <BlockMenu title={collapsed ? user.name : undefined} side="top" menu={user.menu}>
          <Avatar name={user.name} id={user.id} size={36} src={user.avatar} />
          <TwoLines title={user.name} detail={user.email} hidden={collapsed} />
        </BlockMenu>
      )}
    </div>
  );
}

/**
 * Panel frame (MASTER §4): the menu lies on the canvas and the page sits next to it in one rounded
 * frame that scrolls inside. Below lg the page fills the screen and the menu opens as a sheet.
 */
export function AppShell({
  brand,
  mark,
  workspace,
  items,
  groupIcons,
  activeKey,
  path,
  user,
  topbar,
  actions,
  children,
}: {
  /** Full logo for the expanded sidebar and the mobile sheet. */
  brand: ReactNode;
  /** Emblem for the collapsed sidebar and the mobile top bar. */
  mark: ReactNode;
  workspace: Workspace;
  items: NavItem[];
  /** Icon of each accordion group. */
  groupIcons: Record<string, ReactNode>;
  /** Key of the item the current page belongs to. */
  activeKey?: string;
  /** Current address: a new one starts at the top. */
  path: string;
  /** Without it the sidebar has no account menu (support sessions). */
  user?: ShellUser;
  /** Left side of the top bar: where the user is (breadcrumb). */
  topbar: ReactNode;
  /** Right side of the top bar. */
  actions: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const main = useRef<HTMLElement>(null);
  // Layout effect: a page that scrolls to one of its own fields on mount does it after this.
  const shown = useRef(path);
  useLayoutEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    main.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    // The page scrolls inside main, so the keyboard scrolls it only when the focus is in there.
    if (!main.current?.contains(document.activeElement))
      main.current?.focus({ preventScroll: true });
  }, [path]);
  const menu = { brand, mark, workspace, items, groupIcons, activeKey, user };

  return (
    <div className="flex min-h-dvh bg-surface lg:h-dvh lg:overflow-hidden lg:bg-canvas">
      <aside
        className={cn(
          "hidden shrink-0 overflow-hidden transition-[width] duration-(--duration-panel) ease-(--ease-enter) lg:block",
          collapsed ? "w-[68px]" : "w-[256px]",
        )}
      >
        <Sidebar {...menu} collapsed={collapsed} onExpand={() => setCollapsed(false)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:my-2.5 lg:mr-2.5 lg:overflow-hidden lg:rounded-frame lg:border lg:border-border lg:bg-surface">
        <D.Root open={open} onOpenChange={setOpen}>
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-4 lg:static">
            <D.Trigger asChild>
              <Button variant="ghost" size="icon" aria-label="Menüyü aç" className="lg:hidden">
                <Menu />
              </Button>
            </D.Trigger>
            <Button
              variant="ghost"
              size="icon"
              aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
              onClick={() => setCollapsed((c) => !c)}
              className="hidden lg:inline-flex"
            >
              <PanelLeft />
            </Button>
            <span className="lg:hidden">{mark}</span>
            <div className="hidden min-w-0 flex-1 sm:block">{topbar}</div>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">{actions}</div>
          </header>
          <D.Portal>
            <D.Overlay className="mv-fade fixed inset-0 z-40 bg-[rgb(6_18_60/0.35)] backdrop-blur-[2px] lg:hidden" />
            <D.Content className="mv-sheet fixed inset-y-3 left-3 z-50 w-[min(300px,calc(100vw-1.5rem))] rounded-frame bg-canvas shadow-(--shadow-dialog) ring-1 ring-border lg:hidden">
              <D.Title className="sr-only">Menü</D.Title>
              <D.Description className="sr-only">Panel bölümleri</D.Description>
              <D.Close asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Menüyü kapat"
                  className="absolute top-3.5 right-3"
                >
                  <X />
                </Button>
              </D.Close>
              <Sidebar {...menu} onNavigate={() => setOpen(false)} />
            </D.Content>
          </D.Portal>
        </D.Root>

        {/* relative: visually hidden labels would otherwise stretch the document. */}
        <main
          ref={main}
          id="icerik"
          tabIndex={-1}
          className="relative flex min-w-0 flex-1 flex-col outline-none lg:min-h-0 lg:overflow-y-auto lg:[scrollbar-width:thin]"
        >
          {children}
          {/* Room for the bar of a support session. */}
          <div aria-hidden className="h-[var(--support-bar,0px)] shrink-0" />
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
        "mx-auto flex w-full flex-col gap-5 px-4 pt-5 pb-8 sm:px-6 sm:pt-6",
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
          <h1 className="font-heading text-2xl leading-tight font-medium tracking-[-0.02em] sm:text-[27px]">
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
