"use client";
import { t } from "../i18n";

import {
  CollapsibleContent,
  CollapsibleTrigger,
  Root as Collapsible,
} from "@animate-ui/react/primitives/radix-ui/collapsible";
import { ChevronDown, ChevronRight, ChevronUpDown, Menu, X } from "../icons";
import { Dialog as D } from "radix-ui";
import {
  type ReactElement,
  type ReactNode,
  cloneElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../lib";
import { Avatar } from "./badge";
import { Button } from "./button";
import { Illustration, type IllustrationName } from "./empty-state";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./menu";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import {
  Sidebar,
  SidebarBody,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "./sidebar";

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  /** Accordion the page sits in. A group with one visible page is shown as that page. */
  group?: string;
  /** Work that waits for the person on this page; 0 shows nothing. */
  count?: number;
  /** The app's router link, without content: <Link to="…" />. */
  link: ReactElement<{ children?: ReactNode; "aria-current"?: "page" }>;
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
  /** Second line in the top bar: where the person works. */
  detail: string;
  avatar?: string;
  /** DropdownMenuItems. */
  menu: ReactNode;
}

function WorkspaceMark({ name, logo }: { name: string; logo?: string }) {
  // data-slot: the collapse motion fades every other text of the row.
  if (logo)
    return (
      <img
        data-slot="avatar"
        src={logo}
        alt=""
        className="size-9 shrink-0 rounded-[0.6875rem] bg-white object-contain p-1 ring-1 ring-border"
      />
    );
  return (
    <span
      data-slot="avatar"
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-[0.6875rem] bg-ink font-heading text-[0.9375rem] font-semibold text-on-ink"
    >
      {name.charAt(0).toLocaleUpperCase("tr-TR")}
    </span>
  );
}

function TwoLines({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-left leading-snug whitespace-nowrap">
      <span className="truncate text-sm font-semibold">{title}</span>
      <span className="truncate text-xs text-foreground-muted">{detail}</span>
    </span>
  );
}

/** Firm at the top and person at the bottom of the sidebar. */
function BlockMenu({
  title,
  detail,
  mark,
  side,
  menu,
}: {
  title: string;
  detail: string;
  mark: ReactNode;
  side: "top" | "bottom";
  menu?: ReactNode;
}) {
  const { isMobile } = useSidebar();
  const inner = (
    <>
      {mark}
      <TwoLines title={title} detail={detail} />
    </>
  );
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {menu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton size="lg" tooltip={title}>
                {inner}
                <ChevronUpDown aria-hidden className="mr-1 size-4 text-foreground-muted" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side={isMobile ? side : "right"}
              align={side === "top" ? "end" : "start"}
              className="w-60"
            >
              {menu}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="flex items-center gap-2.5 overflow-hidden p-1.5 group-data-[collapsible=icon]:p-0.5">
            {inner}
          </div>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** A block above the person that opens a panel beside the menu (the setup steps). */
export function SidebarPanel({
  title,
  detail,
  mark,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  detail: string;
  /** 36 px; all that stays in the icon rail. */
  mark: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { isMobile } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {/* modal: inside the phone sheet a list outside the sheet would not scroll otherwise. */}
        <Popover modal open={open} onOpenChange={onOpenChange}>
          <PopoverTrigger asChild>
            <SidebarMenuButton
              size="lg"
              tooltip={`${title}, ${detail}`}
              className="aria-expanded:bg-foreground/[0.06]"
            >
              <span data-slot="avatar" className="shrink-0">
                {mark}
              </span>
              <TwoLines title={title} detail={detail} />
              <ChevronRight aria-hidden className="mr-1 size-4 text-foreground-muted" />
            </SidebarMenuButton>
          </PopoverTrigger>
          <PopoverContent
            side={isMobile ? "top" : "right"}
            align={isMobile ? "start" : "end"}
            collisionPadding={12}
            aria-label={title}
            className="max-h-(--radix-popover-content-available-height) w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto [scrollbar-width:thin]"
          >
            {children}
          </PopoverContent>
        </Popover>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

const withCount = (label: string, n: number) =>
  n > 0 ? t("{label}, {count} bekliyor", { label, count: n }) : label;

function Count({ n, active }: { n: number; active?: boolean }) {
  if (n === 0) return null;
  return (
    <span
      className={cn(
        "h-5 min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs leading-5 font-medium tabular-nums",
        active ? "bg-on-primary/20" : "bg-foreground/10",
      )}
    >
      <span aria-hidden>{n > 99 ? "99+" : n}</span>
      <span className="sr-only">, {t("{count} bekliyor", { count: n })}</span>
    </span>
  );
}

/** The icon rail has no room for the number. Outside the row: the collapse motion fades everything in it. */
function RailDot({ n, active }: { n: number; active: boolean }) {
  if (n === 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-1 right-1 hidden size-2 rounded-full group-data-[collapsible=icon]:block",
        active ? "bg-on-primary" : "bg-foreground",
      )}
    />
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

interface MenuProps {
  brand: ReactNode;
  mark: ReactNode;
  workspace: Workspace;
  items: NavItem[];
  groupIcons: Record<string, ReactNode>;
  activeKey?: string;
  /** Above the person: a SidebarPanel. */
  bottom?: ReactNode;
  user?: ShellUser;
}

function MenuContent({
  brand,
  mark,
  workspace,
  items,
  groupIcons,
  activeKey,
  bottom,
  user,
  onNavigate,
}: MenuProps & { onNavigate?: () => void }) {
  const { state, isMobile, setOpen: setSidebar } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;
  const activeGroup = items.find((i) => i.key === activeKey)?.group;
  const [open, setOpen] = useState(activeGroup);
  // A page reached from anywhere shows its own group.
  useEffect(() => setOpen(activeGroup), [activeKey, activeGroup]);

  const nav = useRef<HTMLElement>(null);
  // After the group has finished opening: on a short screen the current page may lie below the fold.
  useEffect(() => {
    const t = setTimeout(
      () => nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }),
      450,
    );
    return () => clearTimeout(t);
  }, [activeKey]);

  const link = (item: NavItem) =>
    cloneElement(
      item.link,
      { "aria-current": item.key === activeKey ? "page" : undefined },
      item.icon,
      <span className="min-w-0 flex-1 truncate">{item.label}</span>,
      <Count n={item.count ?? 0} active={item.key === activeKey} />,
    );

  return (
    // Links in the two menus are portalled, but their clicks still bubble through React to here.
    <div
      className="flex h-full min-h-0 flex-col"
      onClick={(e) => (e.target as Element).closest("a") && onNavigate?.()}
    >
      <SidebarHeader>
        <div className="relative flex h-10 shrink-0 items-center overflow-hidden">
          <span
            className={cn(
              "absolute left-1.5 whitespace-nowrap transition-opacity duration-(--duration-panel)",
              collapsed && "opacity-0",
            )}
          >
            {brand}
          </span>
          <span
            aria-hidden
            className={cn(
              "absolute left-1 transition-opacity duration-(--duration-panel)",
              !collapsed && "opacity-0",
            )}
          >
            {mark}
          </span>
        </div>
        <BlockMenu
          title={workspace.name}
          detail={workspace.detail}
          mark={<WorkspaceMark name={workspace.name} logo={workspace.logo} />}
          side="bottom"
          menu={workspace.menu}
        />
      </SidebarHeader>

      <nav
        ref={nav}
        aria-label={t("Ana menü")}
        className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [scrollbar-width:thin]"
      >
        <SidebarGroup>
          <SidebarGroupLabel aria-hidden>{t("Ana menü")}</SidebarGroupLabel>
          <SidebarMenu>
            {sections(items).map(({ group, items: pages }) => {
              if (!group || pages.length === 1) {
                const page = pages[0]!;
                return (
                  <SidebarMenuItem key={page.key}>
                    <SidebarMenuButton
                      asChild
                      isActive={page.key === activeKey}
                      tooltip={withCount(page.label, page.count ?? 0)}
                    >
                      {link(page)}
                    </SidebarMenuButton>
                    <RailDot n={page.count ?? 0} active={page.key === activeKey} />
                  </SidebarMenuItem>
                );
              }
              const expanded = open === group;
              const here = group === activeGroup;
              const waiting = pages.reduce((n, p) => n + (p.count ?? 0), 0);
              return (
                <Collapsible
                  key={group}
                  asChild
                  open={expanded && !collapsed}
                  onOpenChange={() => {
                    // The icon rail has no room for the pages: it opens first.
                    if (collapsed) setSidebar(true);
                    setOpen(expanded && !collapsed ? undefined : group);
                  }}
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton
                        tooltip={withCount(group, waiting)}
                        // The rail shows the group of the current page in place of the page.
                        isActive={collapsed && here}
                        className={cn(here && "font-semibold")}
                      >
                        {groupIcons[group]}
                        <span className="min-w-0 flex-1 truncate">{group}</span>
                        {/* Open: each page shows its own. */}
                        {!expanded && <Count n={waiting} />}
                        <ChevronRight
                          aria-hidden
                          className={cn(
                            "size-4! text-foreground-muted transition-transform duration-(--duration-panel)",
                            expanded && "rotate-90",
                          )}
                        />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <RailDot n={waiting} active={here} />
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {pages.map((p) => (
                          <SidebarMenuSubItem key={p.key}>
                            <SidebarMenuSubButton isActive={p.key === activeKey}>
                              {link(p)}
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      </nav>

      {(bottom || user) && (
        <SidebarFooter>
          {bottom}
          {user && (
            <BlockMenu
              title={user.name}
              detail={user.email}
              mark={
                <span data-slot="avatar" className="shrink-0">
                  <Avatar name={user.name} id={user.id} size={36} src={user.avatar} />
                </span>
              }
              side="top"
              menu={user.menu}
            />
          )}
        </SidebarFooter>
      )}
    </div>
  );
}

/** The person in the top bar: photo, name and where they work; the same menu as in the sidebar. */
function TopbarProfile({ user }: { user: ShellUser }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("Hesap: {name}", { name: user.name })}
        className="flex items-center gap-2.5 rounded-full p-0.5 transition-colors duration-(--duration-micro) hover:bg-foreground/[0.05] data-[state=open]:bg-foreground/[0.05] xl:rounded-control xl:py-1 xl:pr-2.5 xl:pl-1.5"
      >
        <Avatar name={user.name} id={user.id} size={36} src={user.avatar} />
        <span className="hidden max-w-44 min-w-0 xl:flex">
          <TwoLines title={user.name} detail={user.detail} />
        </span>
        <ChevronDown aria-hidden className="hidden size-4 text-foreground-muted xl:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="border-b border-border px-2.5 pt-1.5 pb-2.5 xl:hidden">
          <TwoLines title={user.name} detail={user.detail} />
        </div>
        {user.menu}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Panel frame (MASTER §4): the menu lies on the canvas and the page sits next to it in one rounded
 * frame that scrolls inside. On phones the page fills the screen and the menu opens as a sheet.
 */
export function AppShell({
  path,
  topbar,
  search,
  actions,
  children,
  ...menu
}: MenuProps & {
  /** Current address: a new one starts at the top. */
  path: string;
  /** Left side of the top bar: where the user is (breadcrumb). */
  topbar: ReactNode;
  /** Middle of the top bar: GlobalSearch. */
  search?: ReactNode;
  /** Right side of the top bar, before the person. */
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <SidebarProvider className="flex min-h-dvh bg-surface md:h-dvh md:overflow-hidden md:bg-canvas">
      <Sidebar>
        <MenuContent {...menu} />
      </Sidebar>
      <Frame path={path} topbar={topbar} search={search} actions={actions} menu={menu}>
        {children}
      </Frame>
    </SidebarProvider>
  );
}

function Frame({
  path,
  topbar,
  search,
  actions,
  menu,
  children,
}: {
  path: string;
  topbar: ReactNode;
  search?: ReactNode;
  actions: ReactNode;
  menu: MenuProps;
  children: ReactNode;
}) {
  const { openMobile, setOpenMobile, isMobile } = useSidebar();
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

  return (
    <div className="flex min-w-0 flex-1 flex-col md:my-2.5 md:mr-2.5 md:overflow-hidden md:rounded-frame md:border md:border-border md:bg-surface">
      <D.Root open={openMobile && isMobile} onOpenChange={setOpenMobile}>
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-1 border-b border-border bg-surface px-3 md:relative md:h-16 md:gap-3 md:px-4">
          <div className="flex min-w-0 items-center gap-2 md:flex-1">
            <D.Trigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("Menüyü aç")} className="md:hidden">
                <Menu />
              </Button>
            </D.Trigger>
            <SidebarTrigger className="hidden md:inline-flex" />
            <div className="hidden min-w-0 md:block">{topbar}</div>
          </div>
          <div className="ml-auto flex justify-center md:ml-0 md:w-[32%] md:min-w-52">{search}</div>
          <div className="flex items-center justify-end gap-1 max-[359px]:[&>[role=switch]]:hidden md:flex-1 md:gap-2">
            {actions}
            {menu.user && <TopbarProfile user={menu.user} />}
          </div>
        </header>
        <D.Portal>
          <D.Overlay className="mv-fade fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] md:hidden" />
          <D.Content className="mv-sheet fixed inset-y-3 left-3 z-50 w-[min(19rem,calc(100vw-1.5rem))] overflow-hidden rounded-frame bg-canvas shadow-(--shadow-dialog) ring-1 ring-border md:hidden">
            <D.Title className="sr-only">{t("Menü")}</D.Title>
            <D.Description className="sr-only">{t("Panel bölümleri")}</D.Description>
            <SidebarBody>
              <MenuContent {...menu} onNavigate={() => setOpenMobile(false)} />
            </SidebarBody>
            <D.Close asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Menüyü kapat")}
                className="absolute top-4 right-3"
              >
                <X />
              </Button>
            </D.Close>
          </D.Content>
        </D.Portal>
      </D.Root>

      {/* relative: visually hidden labels would otherwise stretch the document. */}
      <main
        ref={main}
        id="icerik"
        tabIndex={-1}
        className="relative flex min-w-0 flex-1 flex-col outline-none md:min-h-0 md:overflow-y-auto md:[scrollbar-width:thin]"
      >
        {children}
        {/* Room for the bar of a support session. */}
        <div aria-hidden className="h-[var(--support-bar,0px)] shrink-0" />
      </main>
    </div>
  );
}

/** Where the user is: "Yönetim / Yetkililer". Last item is the current page. */
export function Breadcrumb({ items }: { items: string[] }) {
  return (
    <nav aria-label={t("Konum")}>
      <ol className="flex items-center gap-1.5 text-sm">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li
              key={it}
              className={cn("flex min-w-0 items-center gap-1.5", !last && "max-lg:hidden")}
            >
              {i > 0 && (
                <span aria-hidden className="text-border-strong/60 max-lg:hidden">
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
  lead,
  badge,
  illustration,
  header,
  children,
  width = "wide",
}: {
  title: string;
  /** A record page with its own heading block (it must hold the h1): replaces the standard one. */
  header?: ReactNode;
  /** Page of one record: its logo or photo; the heading becomes a card. */
  lead?: ReactNode;
  /** Status beside the title. */
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Start pages only: the heading becomes a welcome card with this drawing (MASTER §7). */
  illustration?: IllustrationName;
  children: ReactNode;
  width?: "wide" | "narrow";
}) {
  return (
    <div
      data-page
      className={cn(
        "mx-auto flex w-full flex-col gap-5 px-4 pt-5 pb-8 sm:px-6 sm:pt-6",
        width === "wide" ? "max-w-[90rem]" : "max-w-5xl",
      )}
    >
      {header ?? (
        <div
          className={cn(
            "flex justify-between gap-x-6 gap-y-4",
            illustration
              ? "items-center rounded-shell border border-border bg-card px-5 py-4 shadow-shell sm:px-8"
              : lead
                ? "flex-wrap items-center rounded-shell border border-border bg-card p-4 shadow-shell sm:p-5"
                : "flex-wrap items-end",
          )}
        >
          <div
            className={cn(
              "flex min-w-0 gap-4 sm:gap-5",
              lead && "flex-1 basis-80 items-start sm:items-center",
            )}
          >
            {lead}
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <h1 className="font-heading text-2xl leading-tight font-medium tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-[1.6875rem]">
                  {title}
                </h1>
                {badge}
              </div>
              {description && (
                <div className="max-w-2xl text-sm leading-relaxed text-foreground-muted">
                  {description}
                </div>
              )}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          {illustration && (
            <Illustration name={illustration} className="hidden w-52 shrink-0 sm:block" />
          )}
        </div>
      )}
      {children}
    </div>
  );
}
