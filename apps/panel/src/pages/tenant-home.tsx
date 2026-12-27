import { t, rich } from "@motivera/ui/i18n";
import { startTour } from "../lib/tour";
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
  Breadcrumb,
  Button,
  DropdownMenuItem,
  type GlobalSearchItem,
  type NavItem,
  Page,
  Toaster,
  toast,
  ThemeToggle,
  TooltipProvider,
} from "@motivera/ui";
import {
  Blocks,
  BookText,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  CloudDownload,
  CreditCard,
  FileClock,
  Gavel,
  Activity,
  GraduationCap,
  MessageSquareText,
  OctagonAlert,
  Headphones,
  House,
  Layers,
  LayoutDashboard,
  List,
  LockKeyholeOpen,
  LogOut,
  Megaphone,
  MessageSquareMore,
  Route,
  Send,
  Settings,
  ShieldCheck,
  UserRound,
  UsersRound,
  Zap,
} from "@motivera/ui/icons";
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams, Navigate } from "react-router";
import { SupportContext, useSupport } from "@motivera/ui/support";
import emblem from "../../../../brand/motivera-emblem.svg";
import { ChatProvider, useChat } from "../lib/chat";
import { Logo } from "../lib/logo";
import { MODULE_ICONS } from "../lib/module-icons";
import { PanelContext, type PanelState, useAccessChanges, usePanel } from "../lib/panel";
import { followSavedLanguage } from "../lib/language";
import { currentSession, supabase } from "../lib/supabase";
import { PanelPhotos } from "../lib/photos";
import { CLOSED_IN_SUPPORT, clearSupportMode, pageOf, supportMode } from "../lib/support-mode";
import { logoUrl, movedPath } from "../lib/tenant";
import { useWaiting } from "../lib/waiting";
import { StorageMenuItem } from "./storage-menu-item";
import { NotificationBell } from "./notification-bell";
import { Overview } from "./overview";
import { PanelSearch } from "./panel-search";
import { SupportBar, SupportEnded } from "./support-session";
import { SetupPanel, useSetup } from "./setup-checklist";
import { dismissedKey, isFresh } from "./setup-wizard-steps";
import { SystemNewsButton, SystemNewsStrip, useSystemNews } from "./system-news";
import { trialDaysLeft } from "./sales-hero";
import { TrialNotice } from "./trial-notice";

type NavEntry = {
  to: string;
  label: string;
  icon: ReactNode;
  /** Shown when the person holds any of these. */
  permission?: PermissionKey | PermissionKey[];
  /** Owner-only page (billing, doc §14.3). */
  owner?: boolean;
  group?: string;
};

const NAV: NavEntry[] = [
  { to: "", label: t("Genel bakış"), icon: <LayoutDashboard /> },
  {
    to: "talepler",
    label: t(FEATURE_PAGES.talepler.label),
    icon: <MODULE_ICONS.talepler />,
    group: t("İşlerim"),
  },
  {
    to: "onaylar",
    label: t(FEATURE_PAGES.onaylar.label),
    icon: <MODULE_ICONS.onaylar />,
    group: t("İşlerim"),
  },
  {
    to: "personel",
    label: t("Personel"),
    icon: <MODULE_ICONS.personel />,
    permission: "employees.view",
    group: t("İnsan kaynakları"),
  },
  { to: "organizasyon", label: t("Organizasyon"), icon: <Blocks />, group: t("İnsan kaynakları") },
  {
    to: "surecler",
    label: t(FEATURE_PAGES.surecler.label),
    icon: <MODULE_ICONS.surecler />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "izin-takvimi",
    label: t(FEATURE_PAGES["izin-takvimi"].label),
    icon: <CalendarCheck />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "takvim",
    label: t(FEATURE_PAGES.takvim.label),
    icon: <CalendarDays />,
    permission: "calendars.manage",
    group: t("İnsan kaynakları"),
  },
  {
    to: "zimmet",
    label: t(FEATURE_PAGES.zimmet.label),
    icon: <MODULE_ICONS.zimmet />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "avanslar",
    label: t(FEATURE_PAGES.avanslar.label),
    icon: <MODULE_ICONS.avanslar />,
    permission: ["advances.view", "advances.manage"],
    group: t("İnsan kaynakları"),
  },
  {
    to: "disiplin",
    label: t(FEATURE_PAGES.disiplin.label),
    icon: <OctagonAlert />,
    permission: "employees.discipline.view",
    group: t("İnsan kaynakları"),
  },
  {
    to: "performans",
    label: t(FEATURE_PAGES.performans.label),
    icon: <Activity />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "egitimler",
    label: t(FEATURE_PAGES.egitimler.label),
    icon: <GraduationCap />,
    permission: ["employees.training.view", "employees.training.edit"],
    group: t("İnsan kaynakları"),
  },
  {
    to: "anketler",
    label: t(FEATURE_PAGES.anketler.label),
    icon: <MessageSquareText />,
    group: t("İletişim"),
  },
  {
    to: "duyurular",
    label: t(FEATURE_PAGES.duyurular.label),
    icon: <Megaphone />,
    group: t("İletişim"),
  },
  {
    to: "evrak",
    label: t(FEATURE_PAGES.evrak.label),
    icon: <MODULE_ICONS.evrak />,
    group: t("İletişim"),
  },
  {
    to: "akislar",
    label: t(FEATURE_PAGES.akislar.label),
    icon: <Zap />,
    permission: ["flows.view", "flows.manage"],
    group: t("Onay kuralları"),
  },
  {
    to: "yonetmelikler",
    label: t(FEATURE_PAGES.yonetmelikler.label),
    icon: <Gavel />,
    permission: ["policies.view", "policies.manage"],
    group: t("Onay kuralları"),
  },
  {
    to: "raporlar",
    label: t(FEATURE_PAGES.raporlar.label),
    icon: <ChartColumn />,
    permission: [
      "employees.view",
      "employees.documents.view",
      "employees.leave.view",
      "employees.training.view",
      "employees.discipline.view",
      "advances.view",
      "flows.view",
      "policies.manage",
      "announcements.manage",
      "surveys.manage",
      "performance.manage",
      "checklists.manage",
      "assets.manage",
      "documents.manage",
      "members.view",
      "org.edit",
    ],
  },
  { to: "firma", label: t("Firma profili"), icon: <House />, group: t("Yönetim") },
  {
    to: "belge-tasarimi",
    label: t("Belge tasarımı"),
    icon: <Layers />,
    permission: "settings.edit",
    group: t("Yönetim"),
  },
  {
    to: "roller",
    label: t("Roller ve yetkiler"),
    icon: <ShieldCheck />,
    permission: "roles.view",
    group: t("Yönetim"),
  },
  { to: "abonelik", label: t("Abonelik"), icon: <CreditCard />, owner: true, group: t("Yönetim") },
  {
    to: "yasal-metinler",
    label: t("Yasal metinler"),
    icon: <BookText />,
    permission: "settings.edit",
    group: t("Yönetim"),
  },
  {
    to: "denetim",
    label: t("Denetim kayıtları"),
    icon: <FileClock />,
    permission: "audit.view",
    group: t("Yönetim"),
  },
  {
    to: "destek-erisimi",
    label: t("Destek erişimi"),
    icon: <LockKeyholeOpen />,
    permission: ["settings.edit", "audit.view"],
    group: t("Yönetim"),
  },
  {
    to: "veri-kopyasi",
    label: t("Veri kopyası"),
    icon: <CloudDownload />,
    owner: true,
    group: t("Yönetim"),
  },
  { to: "destek", label: t("Destek"), icon: <Headphones /> },
];

/** Pages opened from the top bar and the account menu; only their name is needed here. */
const OFF_MENU: { to: string; label: string; icon: ReactNode; group?: string }[] = [
  { to: "sohbet", label: t(FEATURE_PAGES.sohbet.label), icon: <MessageSquareMore /> },
  { to: "profil", label: t("Profilim"), icon: <UserRound /> },
];

const GROUP_ICONS = {
  İşlerim: <List />,
  "İnsan kaynakları": <UsersRound />,
  İletişim: <Send />,
  "Onay kuralları": <Route />,
  Yönetim: <Settings />,
};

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
    <Page title={t(FEATURE_PAGES[page as keyof typeof FEATURE_PAGES].label)}>
      <div className="flex max-w-xl flex-col items-start gap-4">
        <p className="text-sm text-foreground-muted">
          {t(
            "Bu modül firmanızın paketinde yok. Daha önce girilen bilgiler silinmedi; modül pakete eklenince kaldığı yerden devam eder.",
          )}
          {!panel.isOwner && ` ${t("Paketi Firma Sahibi yönetir.")}`}
        </p>
        {panel.isOwner && !supportMode && (
          <Button asChild>
            <Link to={`/${panel.slug}/abonelik`}>{t("Aboneliği görüntüle")}</Link>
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

/** The firm's package under its name. Only the owner can read the subscription. */
function usePlanName(panel: PanelState) {
  const [name, setName] = useState<string>();
  useEffect(() => {
    if (!panel.isOwner) return;
    let cancelled = false;
    supabase
      .from("tenant_subscriptions")
      .select("plans(name)")
      .eq("tenant_id", panel.tenantId)
      .maybeSingle<{ plans: { name: string } | null }>()
      .then(({ data }) => {
        if (!cancelled) setName(data?.plans?.name);
      });
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.isOwner, panel.revision]);
  return name;
}

/** Opens the chat from any page and shows how many messages wait. */
function ChatButton({ slug }: { slug: string }) {
  const { unread } = useChat();
  return (
    <Button asChild variant="secondary" size="icon" className="relative rounded-full">
      <Link
        to={`/${slug}/sohbet`}
        aria-label={unread ? t("Sohbet, {count} okunmamış", { count: unread }) : t("Sohbet")}
      >
        <MessageSquareMore />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-on-primary">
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
    <Button asChild variant="secondary" size="icon" className="relative rounded-full">
      <Link
        to={`/${slug}/destek${unread.length === 1 ? `/${unread[0]!.id}` : ""}`}
        aria-label={t("Destek, {count} kayıtta yeni yanıt", { count: unread.length })}
      >
        <Headphones />
        <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-on-primary">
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
    onMessage: (ticket) => {
      const base = `/${panel.slug}/destek`;
      if (document.visibilityState === "visible" && window.location.pathname.startsWith(base))
        return;
      toast(t("Destek kaydınıza yanıt geldi"), {
        id: `support-${ticket.id}`,
        description: ticket.subject,
        action: { label: t("Aç"), onClick: () => navigate(`${base}/${ticket.id}`) },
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
  const waiting = useWaiting(panel, !panel.locked && !supportMode);
  const setup = useSetup(panel, location.pathname);
  const answers = (useContext(SupportContext)?.tickets ?? []).filter((t) => t.unread > 0).length;
  const visible = NAV.filter(
    (n) =>
      // IBAN requests are decided in Onay kutusu, also in a package without flows.
      (!pageClosed(panel, n.to) ||
        (n.to === "onaylar" && panel.permissions.has("employees.payroll.edit"))) &&
      (!n.permission || [n.permission].flat().some((k) => panel.permissions.has(k))) &&
      (!n.owner || panel.isOwner) &&
      !(supportMode && CLOSED_IN_SUPPORT.has(n.to)),
  );
  const items: NavItem[] = visible.map((n) => ({
    key: n.to,
    label: n.label,
    icon: n.icon,
    group: n.group,
    count: n.to === "destek" ? answers : waiting[n.to],
    link: <Link to={`/${panel.slug}${n.to ? `/${n.to}` : ""}`} />,
  }));
  const pages: GlobalSearchItem[] = [
    ...visible,
    ...(supportMode ? [] : OFF_MENU.filter((n) => !pageClosed(panel, n.to))),
  ].map((n) => ({
    key: `page-${n.to}`,
    group: t("Sayfalar"),
    label: n.label,
    detail: n.group,
    icon: n.icon,
    to: `/${panel.slug}${n.to ? `/${n.to}` : ""}`,
  }));

  const here = [...NAV, ...OFF_MENU].find((n) => {
    const path = `/${panel.slug}${n.to ? `/${n.to}` : ""}`;
    const current = location.pathname.replace(/\/$/, "");
    return current === path || (n.to !== "" && current.startsWith(`${path}/`));
  });
  const name = panel.fullName || panel.email;
  const avatar = useOwnAvatar(panel);
  const logo = useTenantLogo(panel);
  const plan = usePlanName(panel);
  const daysLeft = trialDaysLeft(panel);
  const news = useSystemNews(panel, !supportMode);

  // A firm where nothing is set up yet meets the wizard once, on the home page.
  if (
    panel.isOwner &&
    setup &&
    !setup.hidden &&
    pageOf(location.pathname).page === "genel-bakis" &&
    isFresh(setup.steps) &&
    !localStorage.getItem(dismissedKey(panel.tenantId))
  )
    return <Navigate to={`/${panel.slug}/kurulum`} replace />;

  return (
    <TooltipProvider>
      <PanelPhotos tenantId={panel.tenantId} revision={panel.revision}>
        <AppShell
          brand={<Logo className="h-7 w-auto" />}
          mark={<img src={emblem} alt="Motivera" className="size-8" />}
          workspace={{
            name: panel.tenantName,
            detail:
              daysLeft > 0
                ? t("Deneme, {count} gün kaldı", { count: daysLeft })
                : plan
                  ? t("{plan} paketi", { plan })
                  : `panel.motivera.app/${panel.slug}`,
            logo,
            menu: (
              <>
                {panel.isOwner && !supportMode && <StorageMenuItem panel={panel} />}
                <DropdownMenuItem asChild>
                  <Link to={`/${panel.slug}/firma`}>
                    <House />
                    {t("Firma profili")}
                  </Link>
                </DropdownMenuItem>
                {panel.isOwner && !supportMode && (
                  <DropdownMenuItem asChild>
                    <Link to={`/${panel.slug}/abonelik`}>
                      <CreditCard />
                      {t("Aboneliği yönet")}
                    </Link>
                  </DropdownMenuItem>
                )}
                {panel.isOwner && setup?.hidden && (
                  <DropdownMenuItem onSelect={() => void setup.setHidden(false)}>
                    <ClipboardList />
                    {t("Kurulum adımlarını göster")}
                  </DropdownMenuItem>
                )}
              </>
            ),
          }}
          items={items}
          groupIcons={GROUP_ICONS}
          activeKey={here?.to}
          path={location.pathname}
          bottom={setup && !setup.hidden && <SetupPanel panel={panel} setup={setup} />}
          user={
            supportMode
              ? undefined
              : {
                  id: panel.userId,
                  name,
                  email: panel.email,
                  detail: panel.tenantName,
                  avatar,
                  menu: (
                    <>
                      <DropdownMenuItem asChild>
                        <Link to={`/${panel.slug}/profil`}>
                          <UserRound />
                          {t("Profilim")}
                        </Link>
                      </DropdownMenuItem>
                      {/* After the menu closed, or the tour opens behind its focus trap. */}
                      <DropdownMenuItem onSelect={() => setTimeout(() => void startTour(), 100)}>
                        <ClipboardList />
                        {t("Paneli tanı")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={onSignOut}>
                        <LogOut />
                        {t("Çıkış yap")}
                      </DropdownMenuItem>
                    </>
                  ),
                }
          }
          topbar={<Breadcrumb items={[here?.group ?? panel.tenantName, here?.label ?? ""]} />}
          search={
            <div data-tour="arama" className="contents">
              <PanelSearch key={panel.tenantId} panel={panel} pages={pages} />
            </div>
          }
          actions={
            <>
              <SupportButton slug={panel.slug} />
              {!panel.locked && !supportMode && panel.features.has("chat") && (
                <ChatButton slug={panel.slug} />
              )}
              {!panel.locked && !supportMode && <NotificationBell />}
              <SystemNewsButton state={news} />
              <ThemeToggle />
            </>
          }
        >
          <SystemNewsStrip state={news} />
          <TrialNotice panel={panel} />
          {children}
        </AppShell>
      </PanelPhotos>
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
    // A support visit keeps the HQ person's own browser language.
    if (!supportMode && !loadedRef.current) void followSavedLanguage(session.user.id);
    const { data, error } = await supabase
      .rpc("panel_access", { p_slug: slug })
      .maybeSingle<{ tenant_id: string; tenant_name: string; second_factor?: string }>();
    if (error || !data) {
      // Not a sign-out: that would also end the person's HQ login. A lost connection does not end the session.
      if (supportMode) return error && loadedRef.current ? undefined : end();
      // The firm may have changed its address: open the same page there.
      const moved = error ? undefined : await movedPath(from);
      if (moved) return navigate(moved, { replace: true });
      const failed = moved === undefined;
      if (!failed) await supabase.auth.signOut({ scope: "local" });
      return navigate("/", {
        replace: true,
        state: failed ? { from } : { notice: t("Bu firmanın paneline giriş yetkiniz yok.") },
      });
    }
    // Asked of people with an authenticator app and in firms that require one (doc §16).
    if (data.second_factor === "verify" || data.second_factor === "enroll")
      return navigate("/_dogrulama", {
        replace: true,
        state: { from, enroll: data.second_factor === "enroll" },
      });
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
    await supabase.auth.signOut({ scope: "local" });
    navigate("/", { replace: true, state: { notice: t("Çıkış yaptınız.") } });
  }

  if (ended) return <SupportEnded />;
  if (!panel)
    return (
      <p role="status" className="sr-only">
        {t("Yükleniyor")}
      </p>
    );

  if (supportMode)
    return (
      <PanelContext.Provider value={panel}>
        {/* --support-bar: sticky save bars stay above the session bar. */}
        <div className="[--support-bar:8rem] sm:[--support-bar:5rem]">
          <PanelFrame panel={panel} onSignOut={end}>
            {CLOSED_IN_SUPPORT.has(pageOf(pathname).page) ? (
              <Page title={t("Bu sayfa destek oturumunda kapalı")}>
                <p className="text-sm text-foreground-muted">
                  {t("Yalnızca firmanın kendi yetkilileri açabilir.")}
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

  // The first-run wizard has the whole screen; it sends everyone but the owner away itself.
  if (pageOf(pathname).page === "kurulum")
    return (
      <PanelContext.Provider value={panel}>
        <Outlet />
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

/** /:slug — start page. */
export function TenantHome() {
  const panel = usePanel();
  return panel.locked ? <HomeView panel={panel} /> : <Overview key={panel.tenantId} />;
}

export function HomeView({ panel, children }: { panel: PanelState; children?: ReactNode }) {
  const first = panel.fullName.split(" ")[0];
  return (
    <Page
      title={first ? t("Merhaba {name}", { name: first }) : t("Hoş geldiniz")}
      description={t("{firm} paneli. Sizi bekleyenler ve firmanın bugünkü durumu burada.", {
        firm: panel.tenantName,
      })}
    >
      {panel.locked && (
        <Alert title={t("Firma hesabınız kilitli")}>
          {rich(
            "Ekibiniz panele ve mobil uygulamaya giriş yapamıyor. Erişimi açmak için {start} veya {ticket}.",
            {
              start: (
                <Link
                  to={`/${panel.slug}/abonelik`}
                  className="font-medium underline underline-offset-4"
                >
                  {t("aboneliğinizi başlatın")}
                </Link>
              ),
              ticket: (
                <Link
                  to={`/${panel.slug}/destek`}
                  className="font-medium underline underline-offset-4"
                >
                  {t("destek kaydı açın")}
                </Link>
              ),
            },
          )}
          {panel.isOwner && (
            <>
              {" "}
              {rich("Verilerinize ihtiyacınız varsa {copy}.", {
                copy: (
                  <Link
                    to={`/${panel.slug}/veri-kopyasi`}
                    className="font-medium underline underline-offset-4"
                  >
                    {t("kopyasını indirin")}
                  </Link>
                ),
              })}
            </>
          )}
        </Alert>
      )}
      {children}
    </Page>
  );
}
