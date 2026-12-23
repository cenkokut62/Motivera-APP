import {
  FEATURE_KEYS,
  FEATURE_PAGES,
  type FeatureKey,
  type PermissionKey,
  pageFeature,
} from "@motivera/shared";
import {
  Alert,
  AppShell,
  Avatar,
  Breadcrumb,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type NavGroup,
  type NavItem,
  Page,
  Toaster,
  toast,
  ThemeToggle,
  TooltipProvider,
} from "@motivera/ui";
import {
  Building2,
  CalendarDays,
  CalendarRange,
  FileSpreadsheet,
  Megaphone,
  MessagesSquare,
  ChevronDown,
  CreditCard,
  FileText,
  FolderDown,
  History,
  Scale,
  LayoutDashboard,
  LifeBuoy,
  LockKeyholeOpen,
  LogOut,
  Network,
  ShieldCheck,
  UserRound,
  Workflow,
} from "lucide-react";
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { SupportContext, useSupport } from "@motivera/ui/support";
import emblem from "../../../../brand/motivera-emblem.svg";
import { ChatProvider, useChat } from "../lib/chat";
import { Logo } from "../lib/logo";
import { MODULE_ICONS } from "../lib/module-icons";
import { PanelContext, type PanelState, useAccessChanges, usePanel } from "../lib/panel";
import { currentSession, supabase } from "../lib/supabase";
import { CLOSED_IN_SUPPORT, clearSupportMode, pageOf, supportMode } from "../lib/support-mode";
import { logoUrl, movedPath } from "../lib/tenant";
import { NotificationBell } from "./notification-bell";
import { Overview } from "./overview";
import { SupportBar, SupportEnded } from "./support-session";
import { SetupChecklist, type SetupState, useSetupState } from "./setup-checklist";

type NavEntry = {
  to: string;
  label: string;
  icon: ReactNode;
  /** Shown when the person holds any of these. */
  permission?: PermissionKey | PermissionKey[];
  /** Owner-only page (billing, doc §14.3). */
  owner?: boolean;
  group: string;
};

/** Bottom of the sidebar, for everyone. */
const FOOTER_NAV: NavEntry[] = [
  { to: "destek", label: "Destek", icon: <LifeBuoy />, group: "" },
  { to: "profil", label: "Profilim", icon: <UserRound />, group: "" },
];

const NAV: NavEntry[] = [
  { to: "", label: "Genel bakış", icon: <LayoutDashboard />, group: "" },
  {
    to: "talepler",
    label: FEATURE_PAGES.talepler.label,
    icon: <MODULE_ICONS.talepler />,
    group: "",
  },
  { to: "onaylar", label: FEATURE_PAGES.onaylar.label, icon: <MODULE_ICONS.onaylar />, group: "" },
  { to: "sohbet", label: FEATURE_PAGES.sohbet.label, icon: <MessagesSquare />, group: "" },
  { to: "duyurular", label: FEATURE_PAGES.duyurular.label, icon: <Megaphone />, group: "" },
  {
    to: "surecler",
    label: FEATURE_PAGES.surecler.label,
    icon: <MODULE_ICONS.surecler />,
    group: "",
  },
  { to: "evrak", label: FEATURE_PAGES.evrak.label, icon: <MODULE_ICONS.evrak />, group: "" },
  { to: "zimmet", label: FEATURE_PAGES.zimmet.label, icon: <MODULE_ICONS.zimmet />, group: "" },
  {
    to: "personel",
    label: "Personel",
    icon: <MODULE_ICONS.personel />,
    permission: "employees.view",
    group: "Şirket",
  },
  { to: "organizasyon", label: "Organizasyon", icon: <Network />, group: "Şirket" },
  {
    to: "izin-takvimi",
    label: FEATURE_PAGES["izin-takvimi"].label,
    icon: <CalendarRange />,
    permission: "employees.leave.view",
    group: "Şirket",
  },
  {
    to: "raporlar",
    label: FEATURE_PAGES.raporlar.label,
    icon: <FileSpreadsheet />,
    permission: ["employees.view", "employees.leave.view", "assets.manage", "documents.manage"],
    group: "Şirket",
  },
  {
    to: "yonetmelikler",
    label: FEATURE_PAGES.yonetmelikler.label,
    icon: <Scale />,
    permission: ["policies.view", "policies.manage"],
    group: "Şirket",
  },
  {
    to: "akislar",
    label: FEATURE_PAGES.akislar.label,
    icon: <Workflow />,
    permission: ["flows.view", "flows.manage"],
    group: "Şirket",
  },
  {
    to: "takvim",
    label: FEATURE_PAGES.takvim.label,
    icon: <CalendarDays />,
    permission: "calendars.manage",
    group: "Şirket",
  },
  { to: "firma", label: "Firma profili", icon: <Building2 />, group: "Yönetim" },
  {
    to: "roller",
    label: "Roller ve yetkiler",
    icon: <ShieldCheck />,
    permission: "roles.view",
    group: "Yönetim",
  },
  {
    to: "yasal-metinler",
    label: "Yasal metinler",
    icon: <FileText />,
    permission: "settings.edit",
    group: "Yönetim",
  },
  {
    to: "denetim",
    label: "Denetim kayıtları",
    icon: <History />,
    permission: "audit.view",
    group: "Yönetim",
  },
  {
    to: "destek-erisimi",
    label: "Destek erişimi",
    icon: <LockKeyholeOpen />,
    permission: ["settings.edit", "audit.view"],
    group: "Yönetim",
  },
  { to: "abonelik", label: "Abonelik", icon: <CreditCard />, owner: true, group: "Yönetim" },
  {
    to: "veri-kopyasi",
    label: "Veri kopyası",
    icon: <FolderDown />,
    owner: true,
    group: "Yönetim",
  },
];

/** The firm's package does not contain this page. */
const pageClosed = (panel: PanelState, page: string) => {
  const feature = pageFeature(page);
  return feature !== undefined && !panel.features.has(feature);
};
/** Off the menu when the package lacks them, but still open by address: running requests must finish. */
const ALWAYS_OPEN = new Set(["talepler", "onaylar"]);

/** The page, or why the package keeps it closed. */
function PackagePage({ panel }: { panel: PanelState }) {
  const { page } = pageOf(useLocation().pathname);
  if (!pageClosed(panel, page) || ALWAYS_OPEN.has(page)) return <Outlet />;
  return (
    <Page title={FEATURE_PAGES[page as keyof typeof FEATURE_PAGES].label}>
      <div className="flex max-w-xl flex-col items-start gap-4">
        <p className="text-sm text-foreground-muted">
          Bu modül firmanızın paketinde yok. Daha önce girilen bilgiler silinmedi; modül pakete
          eklenince kaldığı yerden devam eder.
          {!panel.isOwner && " Paketi Firma Sahibi yönetir."}
        </p>
        {panel.isOwner && !supportMode && (
          <Button asChild>
            <Link to={`/${panel.slug}/abonelik`}>Aboneliği görüntüle</Link>
          </Button>
        )}
      </div>
    </Page>
  );
}

/** Photo of the signed-in person's own card in this tenant, if any. */
function useOwnAvatar(panel: PanelState) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    // Own card is readable without employees.view (PR 2.4b).
    supabase
      .from("employees")
      .select("avatar_path")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", panel.userId)
      .maybeSingle()
      .then(async ({ data }) => {
        const path = data?.avatar_path as string | null | undefined;
        const signed = path
          ? (await supabase.storage.from("avatars").createSignedUrl(path, 3600)).data
          : null;
        if (!cancelled) setSrc(signed?.signedUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.userId, panel.revision]);
  return src;
}

/** The firm's logo for the sidebar. */
function useTenantLogo(panel: PanelState) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("tenant_profiles")
      .select("logo_path")
      .eq("tenant_id", panel.tenantId)
      .maybeSingle()
      .then(async ({ data }) => {
        const url = await logoUrl(data?.logo_path);
        if (!cancelled) setSrc(url);
      });
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.revision]);
  return src;
}

/** Opens the chat from any page and shows how many messages wait. */
function ChatButton({ slug }: { slug: string }) {
  const { unread } = useChat();
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link to={`/${slug}/sohbet`} aria-label={unread ? `Sohbet, ${unread} okunmamış` : "Sohbet"}>
        <MessagesSquare />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-on-primary">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}

/** Only while an answer of the Motivera team waits. */
function SupportButton({ slug }: { slug: string }) {
  const unread = (useContext(SupportContext)?.tickets ?? []).filter((t) => t.unread > 0);
  if (unread.length === 0) return null;
  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link
        to={`/${slug}/destek${unread.length === 1 ? `/${unread[0]!.id}` : ""}`}
        aria-label={`Destek, ${unread.length} kayıtta yeni yanıt`}
      >
        <LifeBuoy />
        <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-on-primary">
          {unread.length > 9 ? "9+" : unread.length}
        </span>
      </Link>
    </Button>
  );
}

/** Support tickets for every page; also for a locked firm, whose owner may need help most. */
function SupportProvider({ panel, children }: { panel: PanelState; children: ReactNode }) {
  const navigate = useNavigate();
  const support = useSupport({
    client: supabase,
    tenantId: panel.tenantId,
    userId: panel.userId,
    onMessage: (t) => {
      const base = `/${panel.slug}/destek`;
      if (document.visibilityState === "visible" && window.location.pathname.startsWith(base))
        return;
      toast("Destek kaydınıza yanıt geldi", {
        id: `support-${t.id}`,
        description: t.subject,
        action: { label: "Aç", onClick: () => navigate(`${base}/${t.id}`) },
      });
    },
  });
  return <SupportContext.Provider value={support}>{children}</SupportContext.Provider>;
}

/** Sidebar, user menu and content area around every signed-in panel page. */
export function PanelFrame({
  panel,
  onSignOut,
  children,
}: {
  panel: PanelState;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const location = useLocation();
  const visible = NAV.filter(
    (n) =>
      !pageClosed(panel, n.to) &&
      (!n.permission || [n.permission].flat().some((k) => panel.permissions.has(k))) &&
      (!n.owner || panel.isOwner) &&
      !(supportMode && CLOSED_IN_SUPPORT.has(n.to)),
  );
  const toItem = (n: NavEntry): NavItem => ({
    key: n.to,
    label: n.label,
    icon: n.icon,
    render: ({ className, children: inner, onNavigate }) => (
      <NavLink
        to={`/${panel.slug}${n.to ? `/${n.to}` : ""}`}
        end={!n.to}
        onClick={onNavigate}
        className={({ isActive }) => className(isActive)}
      >
        {inner}
      </NavLink>
    ),
  });
  const groups: NavGroup[] = [...new Set(visible.map((n) => n.group))].map((g) => ({
    label: g || undefined,
    items: visible.filter((n) => n.group === g).map(toItem),
  }));

  const here = [...NAV, ...FOOTER_NAV].find((n) => {
    const path = `/${panel.slug}${n.to ? `/${n.to}` : ""}`;
    const current = location.pathname.replace(/\/$/, "");
    return current === path || (n.to !== "" && current.startsWith(`${path}/`));
  });
  const name = panel.fullName || panel.email;
  const avatar = useOwnAvatar(panel);
  const logo = useTenantLogo(panel);

  return (
    <TooltipProvider>
      <AppShell
        brand={<Logo className="h-7 w-auto" />}
        mark={<img src={emblem} alt="Motivera" className="size-8" />}
        workspace={{ name: panel.tenantName, detail: `panel.motivera.app/${panel.slug}`, logo }}
        groups={groups}
        footer={supportMode ? [] : FOOTER_NAV.map(toItem)}
        topbar={
          <Breadcrumb
            items={[panel.tenantName, ...(here?.group ? [here.group] : []), here?.label ?? ""]}
          />
        }
        actions={
          <>
            <SupportButton slug={panel.slug} />
            {!panel.locked && !supportMode && panel.features.has("chat") && (
              <ChatButton slug={panel.slug} />
            )}
            {!panel.locked && !supportMode && <NotificationBell />}
            <ThemeToggle />
            {!supportMode && (
              <DropdownMenu>
                <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-full py-1 transition sm:pr-2 sm:pl-1-colors hover:bg-surface-muted">
                  <Avatar name={name} id={panel.userId} size={34} src={avatar} />
                  <span className="hidden max-w-40 truncate text-sm font-medium md:block">
                    {name}
                  </span>
                  <ChevronDown className="hidden size-4 text-foreground-muted md:block" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <div className="flex items-center gap-3 px-2.5 py-2">
                    <Avatar name={name} id={panel.userId} size={36} src={avatar} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold">{name}</span>
                      <span className="truncate text-xs text-foreground-muted">{panel.email}</span>
                    </span>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to={`/${panel.slug}/profil`}>
                      <UserRound />
                      Profilim
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onSignOut}>
                    <LogOut />
                    Çıkış yap
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      >
        <TrialNotice panel={panel} />
        {children}
      </AppShell>
      <Toaster />
    </TooltipProvider>
  );
}

/**
 * /:slug/* — the signed-in panel. Checks panel.access on load and on every access change in the
 * tenant (doc §5: changes reach open sessions at once); without it the session ends.
 */
export function PanelLayout() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<PanelState | null>(null);
  const [ended, setEnded] = useState(false);
  const end = useCallback(() => {
    clearSupportMode();
    setEnded(true);
  }, []);
  const { pathname } = useLocation();
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    // The common sign-in page brings the person back here.
    const from = window.location.pathname + window.location.search + window.location.hash;
    const session = await currentSession();
    if (!session) return navigate("/", { replace: true, state: { from } });
    const { data, error } = await supabase
      .rpc("panel_access", { p_slug: slug })
      .maybeSingle<{ tenant_id: string; tenant_name: string }>();
    if (error || !data) {
      // Not a sign-out: that would also end the person's HQ login. A lost connection does not end the session.
      if (supportMode) return error && loadedRef.current ? undefined : end();
      // The firm may have changed its address: open the same page there.
      const moved = error ? undefined : await movedPath(from);
      if (moved) return navigate(moved, { replace: true });
      const failed = moved === undefined;
      if (!failed) await supabase.auth.signOut();
      return navigate("/", {
        replace: true,
        state: failed ? { from } : { notice: "Bu firmanın paneline giriş yetkiniz yok." },
      });
    }
    const [{ data: keys }, { data: tenant }, { data: features }] = await Promise.all([
      supabase.rpc("my_permissions", { p_tenant_id: data.tenant_id }),
      supabase
        .from("tenants")
        .select("status, owner_user_id, trial_ends_at")
        .eq("id", data.tenant_id)
        .single(),
      supabase.rpc("my_features", { p_tenant_id: data.tenant_id }),
    ]);
    loadedRef.current = true;
    const user = session.user;
    setPanel((prev) => ({
      slug,
      tenantId: data.tenant_id,
      tenantName: data.tenant_name,
      locked: tenant?.status === "locked" || tenant?.status === "anonymization_ready",
      trialEndsAt: tenant?.status === "trial" ? tenant.trial_ends_at : null,
      isOwner: !supportMode && tenant?.owner_user_id === user.id,
      userId: user.id,
      email: user.email ?? "",
      fullName: (user.user_metadata?.full_name as string | undefined) ?? "",
      permissions: new Set((keys ?? []) as PermissionKey[]),
      // The database enforces the package; when it does not answer, the menu hides nothing.
      features: new Set((features ?? FEATURE_KEYS) as FeatureKey[]),
      revision: (prev?.revision ?? 0) + 1,
      refresh: () => void loadRef.current(),
    }));
  }, [slug, navigate, end]);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void load();
  }, [load]);
  useAccessChanges(panel?.tenantId, load);

  async function signOut() {
    await supabase.auth.signOut();
    navigate("/", { replace: true, state: { notice: "Çıkış yaptınız." } });
  }

  if (ended) return <SupportEnded />;
  if (!panel)
    return (
      <p role="status" className="sr-only">
        Yükleniyor
      </p>
    );

  if (supportMode)
    return (
      <PanelContext.Provider value={panel}>
        {/* --support-bar: sticky save bars stay above the session bar. */}
        <div className="pb-24 [--support-bar:8rem] sm:[--support-bar:5rem]">
          <PanelFrame panel={panel} onSignOut={end}>
            {CLOSED_IN_SUPPORT.has(pageOf(pathname).page) ? (
              <Page title="Bu sayfa destek oturumunda kapalı">
                <p className="text-sm text-foreground-muted">
                  Yalnızca firmanın kendi yetkilileri açabilir.
                </p>
              </Page>
            ) : (
              <PackagePage panel={panel} />
            )}
          </PanelFrame>
        </div>
        <SupportBar mode={supportMode} panel={panel} onEnd={end} />
      </PanelContext.Provider>
    );

  return (
    <PanelContext.Provider value={panel}>
      <ChatProvider panel={panel}>
        <SupportProvider panel={panel}>
          <PanelFrame panel={panel} onSignOut={signOut}>
            <PackagePage panel={panel} />
          </PanelFrame>
        </SupportProvider>
      </ChatProvider>
    </PanelContext.Provider>
  );
}

/** Last 7 days of the trial (doc §14.3): a notice on every page; the owner gets the billing link. */
function TrialNotice({ panel }: { panel: PanelState }) {
  if (!panel.trialEndsAt) return null;
  const daysLeft = Math.ceil((new Date(panel.trialEndsAt).getTime() - Date.now()) / 86_400_000);
  if (daysLeft > 7 || daysLeft < 1) return null;
  const when = daysLeft === 1 ? "bugün" : `${daysLeft} gün sonra`;
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
      <Alert tone="info">
        Deneme süreniz {when} bitiyor. Sonrasında ekibiniz panele ve mobil uygulamaya giriş yapamaz.{" "}
        {panel.isOwner ? (
          <Link to={`/${panel.slug}/abonelik`} className="font-medium underline underline-offset-4">
            Aboneliği başlatın
          </Link>
        ) : (
          "Kesintisiz devam etmek için firma sahibinizin aboneliği başlatması gerekir."
        )}
      </Alert>
    </div>
  );
}

/** /:slug — start page: the setup checklist until the dashboard modules arrive (PR U3). */
export function TenantHome() {
  const panel = usePanel();
  const { state, setHidden } = useSetupState(panel);
  return (
    <HomeView panel={panel} setup={state} onSetHidden={setHidden}>
      {!panel.locked && <Overview key={panel.tenantId} />}
    </HomeView>
  );
}

export function HomeView({
  panel,
  setup,
  onSetHidden,
  children,
}: {
  panel: PanelState;
  /** null while loading or for people who cannot read the steps. */
  setup: SetupState | null;
  onSetHidden: (hidden: boolean) => Promise<boolean>;
  children?: ReactNode;
}) {
  const first = panel.fullName.split(" ")[0];
  return (
    <Page
      title={first ? `Merhaba ${first}` : "Hoş geldiniz"}
      description={`${panel.tenantName} paneli. Sizi bekleyenler ve firmanın bugünkü durumu burada.`}
      illustration="day"
    >
      {panel.locked && (
        <Alert title="Firma hesabınız kilitli">
          Ekibiniz panele ve mobil uygulamaya giriş yapamıyor. Erişimi açmak için{" "}
          <Link to={`/${panel.slug}/abonelik`} className="font-medium underline underline-offset-4">
            aboneliğinizi başlatın
          </Link>{" "}
          veya{" "}
          <Link to={`/${panel.slug}/destek`} className="font-medium underline underline-offset-4">
            destek kaydı açın
          </Link>
          .
          {panel.isOwner && (
            <>
              {" "}
              Verilerinize ihtiyacınız varsa{" "}
              <Link
                to={`/${panel.slug}/veri-kopyasi`}
                className="font-medium underline underline-offset-4"
              >
                kopyasını indirin
              </Link>
              .
            </>
          )}
        </Alert>
      )}
      {setup && !panel.locked && (
        <SetupChecklist panel={panel} state={setup} onSetHidden={onSetHidden} />
      )}
      {children}
    </Page>
  );
}
