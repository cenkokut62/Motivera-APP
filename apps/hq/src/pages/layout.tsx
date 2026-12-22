import type { HqPermissionKey } from "@motivera/shared";
import {
  AppShell,
  Avatar,
  Breadcrumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type NavGroup,
  Page,
  Toaster,
  ThemeToggle,
  TooltipProvider,
} from "@motivera/ui";
import {
  Building2,
  ChevronDown,
  History,
  Package,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Users,
  Smartphone,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import emblem from "../../../../brand/motivera-emblem.svg";
import { Logo } from "../lib/logo";
import { HqContext, type HqState, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

const NAV: {
  to: string;
  label: string;
  icon: ReactNode;
  permission?: HqPermissionKey;
  group: string;
}[] = [
  { to: "/", label: "Genel bakış", icon: <LayoutDashboard />, group: "" },
  {
    to: "/firmalar",
    label: "Firmalar",
    icon: <Building2 />,
    permission: "hq.tenants.view",
    group: "Müşteriler",
  },
  {
    to: "/paketler",
    label: "Paketler",
    icon: <Package />,
    permission: "hq.plans.manage",
    group: "Müşteriler",
  },
  {
    to: "/mobil",
    label: "Mobil uygulama",
    icon: <Smartphone />,
    permission: "hq.mobile.manage",
    group: "Ürün",
  },
  { to: "/ekip", label: "HQ ekibi", icon: <Users />, permission: "hq.staff.view", group: "Ekip" },
  { to: "/roller", label: "Roller ve yetkiler", icon: <ShieldCheck />, group: "Ekip" },
  {
    to: "/denetim",
    label: "Denetim kayıtları",
    icon: <History />,
    permission: "hq.staff.view",
    group: "Ekip",
  },
];

/**
 * Every signed-in HQ page. Needs a session, 2FA (aal2) and an hq_staff row; otherwise back to
 * /giris or /2fa. RLS enforces the same rules, this only routes the user.
 */
export function HqLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [hq, setHq] = useState<HqState | null>(null);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getSession();
    if (!auth.session) return navigate("/giris", { replace: true });
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== "aal2") return navigate("/2fa", { replace: true });
    const user = auth.session.user;
    const [staff, keys] = await Promise.all([
      supabase.from("hq_staff").select("user_id").eq("user_id", user.id).maybeSingle(),
      supabase.rpc("my_hq_permissions"),
    ]);
    if (!staff.data) {
      if (!staff.error) await supabase.auth.signOut();
      return navigate("/giris", { replace: true });
    }
    setHq((prev) => ({
      userId: user.id,
      email: user.email ?? "",
      fullName: (user.user_metadata?.full_name as string | undefined) ?? "",
      permissions: new Set((keys.data ?? []) as HqPermissionKey[]),
      revision: (prev?.revision ?? 0) + 1,
      refresh: () => void loadRef.current(),
    }));
  }, [navigate]);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    await supabase.auth.signOut();
    navigate("/giris", { replace: true, state: { notice: "Çıkış yaptınız." } });
  }

  if (!hq)
    return (
      <p role="status" className="sr-only">
        Yükleniyor
      </p>
    );

  const visible = NAV.filter((n) => !n.permission || hq.permissions.has(n.permission));
  const groups: NavGroup[] = [...new Set(visible.map((n) => n.group))].map((g) => ({
    label: g || undefined,
    items: visible
      .filter((n) => n.group === g)
      .map((n) => ({
        key: n.to,
        label: n.label,
        icon: n.icon,
        render: ({ className, children, onNavigate }) => (
          <NavLink
            to={n.to}
            end
            onClick={onNavigate}
            className={({ isActive }) => className(isActive)}
          >
            {children}
          </NavLink>
        ),
      })),
  }));
  const path = location.pathname.replace(/\/$/, "") || "/";
  const here = NAV.find((n) => path === n.to || (n.to !== "/" && path.startsWith(`${n.to}/`)));
  const name = hq.fullName || hq.email;

  return (
    <HqContext.Provider value={hq}>
      <TooltipProvider>
        <AppShell
          brand={<Logo className="h-7 w-auto" />}
          mark={<img src={emblem} alt="Motivera" className="size-8" />}
          workspace={{ name: "Motivera HQ", detail: "hq.motivera.app" }}
          groups={groups}
          topbar={
            <Breadcrumb items={["HQ", ...(here?.group ? [here.group] : []), here?.label ?? ""]} />
          }
          actions={
            <>
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-full py-1 pr-2 pl-1 transition-colors hover:bg-surface-muted">
                  <Avatar name={name} id={hq.userId} size={34} />
                  <span className="hidden max-w-40 truncate text-sm font-medium md:block">
                    {name}
                  </span>
                  <ChevronDown className="hidden size-4 text-foreground-muted md:block" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <div className="flex items-center gap-3 px-2.5 py-2">
                    <Avatar name={name} id={hq.userId} size={36} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold">{name}</span>
                      <span className="truncate text-xs text-foreground-muted">{hq.email}</span>
                    </span>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={signOut}>
                    <LogOut />
                    Çıkış yap
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        >
          <Outlet />
        </AppShell>
        <Toaster />
      </TooltipProvider>
    </HqContext.Provider>
  );
}

/** / — start page until the dashboard arrives. */
export function HqHome() {
  const hq = useHq();
  const first = hq.fullName.split(" ")[0];
  return (
    <Page
      title={first ? `Merhaba ${first}` : "Hoş geldiniz"}
      description="Motivera HQ. Firmaları ve paketleri sol menüden yönetin; e-posta şablonları eklendikçe burada görünecek."
    >
      {null}
    </Page>
  );
}
