import type { HqPermissionKey } from "@motivera/shared";
import {
  AppShell,
  Button,
  Breadcrumb,
  DropdownMenuItem,
  type GlobalSearchItem,
  type NavItem,
  toast,
  Toaster,
  ThemeToggle,
  TooltipProvider,
} from "@motivera/ui";
import { Contact, Handshake, Landmark, ServerCog, ShieldAlert } from "lucide-react";
import {
  Activity,
  FileClock,
  Headphones,
  House,
  Layers,
  LayoutDashboard,
  LogOut,
  UserRound,
  Mail,
  Megaphone,
  ShieldCheck,
  Smartphone,
  Users,
  Zap,
  Blocks,
  CalendarDays,
} from "@motivera/ui/icons";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { SupportContext, useSupport, useSupportState } from "@motivera/ui/support";
import emblem from "../../../../brand/motivera-emblem.svg";
import { Logo } from "../lib/logo";
import { HqPhotos, PhotoInput } from "../lib/photos";
import { FirmChangesContext, HqContext, type HqState, useFirmChanges, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { HqSearch } from "./hq-search";

const SUPPORT_KEYS: HqPermissionKey[] = ["hq.support.view", "hq.support.manage"];

const NAV: {
  to: string;
  label: string;
  icon: ReactNode;
  /** Shown when the person holds any of these. */
  permission?: HqPermissionKey | HqPermissionKey[];
  group?: string;
}[] = [
  { to: "/", label: "Genel bakış", icon: <LayoutDashboard /> },
  {
    to: "/firmalar",
    label: "Firmalar",
    icon: <House />,
    permission: "hq.tenants.view",
    group: "Müşteriler",
  },
  {
    to: "/destek",
    label: "Destek",
    icon: <Headphones />,
    permission: SUPPORT_KEYS,
    group: "Müşteriler",
  },
  {
    to: "/duyurular",
    label: "Firma duyuruları",
    icon: <Megaphone />,
    permission: "hq.announcements.manage",
    group: "Müşteriler",
  },
  {
    to: "/otomasyon",
    label: "Otomasyon",
    icon: <Zap />,
    permission: "hq.automations.manage",
    group: "Müşteriler",
  },
  {
    to: "/eposta-sablonlari",
    label: "E-posta şablonları",
    icon: <Mail />,
    permission: "hq.email_templates.edit",
    group: "Müşteriler",
  },
  {
    to: "/odemeler",
    label: "Ödemeler",
    icon: <Landmark />,
    permission: [
      "hq.billing.manage",
      "hq.bank.manage",
      "hq.bank.approve",
      "hq.accounting.export",
      "hq.bank.statements",
      "hq.refunds.open",
      "hq.refunds.approve",
    ],
    group: "Gelir",
  },
  {
    to: "/paketler",
    label: "Paketler",
    icon: <Layers />,
    permission: "hq.plans.manage",
    group: "Gelir",
  },
  {
    to: "/mobil",
    label: "Mobil uygulama",
    icon: <Smartphone />,
    permission: "hq.mobile.manage",
    group: "Ürün",
  },
  {
    to: "/sablonlar",
    label: "Hazır şablonlar",
    icon: <Blocks />,
    permission: "hq.templates.manage",
    group: "Ürün",
  },
  {
    to: "/tatiller",
    label: "Resmi tatiller",
    icon: <CalendarDays />,
    permission: "hq.holidays.manage",
    group: "Ürün",
  },
  {
    to: "/sistem",
    label: "Sistem izleme",
    icon: <Activity />,
    permission: "hq.system.view",
    group: "Sistem",
  },
  {
    to: "/guvenlik",
    label: "Güvenlik",
    icon: <ShieldAlert />,
    permission: "hq.security.manage",
    group: "Sistem",
  },
  {
    to: "/denetim",
    label: "Denetim kayıtları",
    icon: <FileClock />,
    permission: "hq.staff.view",
    group: "Sistem",
  },
  { to: "/ekip", label: "HQ ekibi", icon: <Users />, permission: "hq.staff.view", group: "Ekip" },
  { to: "/roller", label: "Roller ve yetkiler", icon: <ShieldCheck />, group: "Ekip" },
];

/** Groups with one page show that page itself, so "Gelir" and "Ürün" need an icon with their second page. */
const GROUP_ICONS = {
  Müşteriler: <Handshake />,
  Sistem: <ServerCog />,
  Ekip: <Contact />,
};

/** Tickets for every page; loads nothing without the permission. */
function SupportProvider({ hq, children }: { hq: HqState; children: ReactNode }) {
  const navigate = useNavigate();
  const support = useSupport({
    client: supabase,
    tenantId: null,
    userId: hq.userId,
    enabled: SUPPORT_KEYS.some((k) => hq.permissions.has(k)),
    onMessage: (t) => {
      // Somebody else already has it.
      if (t.assignee_id && t.assignee_id !== hq.userId) return;
      if (document.visibilityState === "visible" && window.location.pathname.startsWith("/destek"))
        return;
      toast(`${t.tenant_name} yazdı`, {
        id: `support-${t.id}`,
        description: `#${t.number} · ${t.subject}`,
        action: { label: "Aç", onClick: () => navigate(`/destek/${t.id}`) },
      });
    },
  });
  return <SupportContext.Provider value={support}>{children}</SupportContext.Provider>;
}

/** Tickets that wait for this person, or for anybody when nobody has them. */
function useWaitingTickets() {
  const hq = useHq();
  const { tickets } = useSupportState();
  return (tickets ?? []).filter(
    (t) => t.status === "open" && (!t.assignee_id || t.assignee_id === hq.userId),
  ).length;
}

function SupportButton() {
  const waiting = useWaitingTickets();
  return (
    <Button asChild variant="secondary" size="icon" className="relative rounded-full">
      <Link
        to="/destek"
        aria-label={waiting ? `Destek, ${waiting} kayıt yanıt bekliyor` : "Destek"}
      >
        <Headphones />
        {waiting > 0 && (
          <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-on-primary">
            {waiting > 9 ? "9+" : waiting}
          </span>
        )}
      </Link>
    </Button>
  );
}

/**
 * Every signed-in HQ page. Needs a session, 2FA (aal2) and an hq_staff row; otherwise back to
 * /giris or /2fa. RLS enforces the same rules, this only routes the user.
 */
export function HqLayout() {
  const navigate = useNavigate();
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

  const firmChanges = useFirmChanges(hq?.permissions.has("hq.tenants.view") ?? false);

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

  return (
    <HqContext.Provider value={hq}>
      <FirmChangesContext.Provider value={firmChanges}>
        <SupportProvider hq={hq}>
          <HqFrame onSignOut={signOut} />
        </SupportProvider>
      </FirmChangesContext.Provider>
    </HqContext.Provider>
  );
}

function HqFrame({ onSignOut }: { onSignOut: () => void }) {
  const hq = useHq();
  const photo = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState(0);
  const location = useLocation();
  const waiting = useWaitingTickets();
  const visible = NAV.filter(
    (n) => !n.permission || [n.permission].flat().some((k) => hq.permissions.has(k)),
  );
  const items: NavItem[] = visible.map((n) => ({
    key: n.to,
    label: n.label,
    icon: n.icon,
    group: n.group,
    count: n.to === "/destek" ? waiting : undefined,
    link: <Link to={n.to} />,
  }));
  const pages: GlobalSearchItem[] = visible.map((n) => ({
    key: `page-${n.to}`,
    group: "Sayfalar",
    label: n.label,
    detail: n.group,
    icon: n.icon,
    to: n.to,
  }));
  const path = location.pathname.replace(/\/$/, "") || "/";
  const here = NAV.find((n) => path === n.to || (n.to !== "/" && path.startsWith(`${n.to}/`)));
  const name = hq.fullName || hq.email;

  return (
    <TooltipProvider>
      <HqPhotos version={photos}>
        <PhotoInput input={photo} userId={hq.userId} onDone={() => setPhotos((n) => n + 1)} />
        <AppShell
          brand={<Logo className="h-7 w-auto" />}
          mark={<img src={emblem} alt="Motivera" className="size-8" />}
          workspace={{ name: "Motivera HQ", detail: "hq.motivera.app" }}
          items={items}
          groupIcons={GROUP_ICONS}
          activeKey={here?.to}
          path={location.pathname}
          user={{
            id: hq.userId,
            name,
            email: hq.email,
            detail: "Motivera HQ",
            menu: (
              <>
                <DropdownMenuItem onSelect={() => photo.current?.click()}>
                  <UserRound />
                  Fotoğraf yükle
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onSignOut}>
                  <LogOut />
                  Çıkış yap
                </DropdownMenuItem>
              </>
            ),
          }}
          topbar={<Breadcrumb items={[here?.group ?? "Motivera HQ", here?.label ?? ""]} />}
          search={<HqSearch hq={hq} pages={pages} />}
          actions={
            <>
              {SUPPORT_KEYS.some((k) => hq.permissions.has(k)) && <SupportButton />}
              <ThemeToggle />
            </>
          }
        >
          <Outlet />
        </AppShell>
      </HqPhotos>
      <Toaster />
    </TooltipProvider>
  );
}
