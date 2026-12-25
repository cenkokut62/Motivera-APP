import {
  EMPLOYEE_RANGES,
  SECTORS,
  SUBSCRIPTION_STATUS,
  type TenantProfile,
} from "@motivera/shared";
import {
  Alert,
  type AnimatedIcon,
  Badge,
  Block,
  Button,
  Fact,
  Facts,
  type IconTone,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  blockBodyClass,
} from "@motivera/ui";
import {
  CopyButton,
  TenantLogo,
  TenantProfileDetails,
  profileProgress,
} from "@motivera/ui/tenant-profile";
import {
  ArrowLeft,
  CalendarCheck,
  ChartColumn,
  CircleUserRound,
  ClipboardList,
  CreditCard,
  ExternalLink,
  EyeOff,
  FileClock,
  Hourglass,
  House,
  LayoutDashboard,
  Link2,
  Lock,
  Mail,
  Headphones,
  ShieldCheck,
  Users,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { useFirmRevision, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { SupportAccessCard } from "./support-access";
import { StatusButton, TenantActions, TenantTimeline } from "./tenant-actions";
import { TenantBilling } from "./tenant-billing";
import { TenantCare, TenantTickets } from "./tenant-care";
import { TenantMail } from "./tenant-mail";
import { TenantSecurity } from "./tenant-security";
import { HealthBlock, TenantUsage } from "./tenant-usage";
import { DAY, PANEL_HOST, STATUS, type Tenant, loadTenants } from "./tenants";

/** Subscription states after which nothing is paid any more. */
const ENDED = ["canceled", "unpaid", "incomplete_expired"];

interface OldSlug {
  slug: string;
  retired_at: string;
  redirects_until: string;
}
interface Data {
  tenant: Tenant;
  /** null: an anonymized firm has no profile. */
  profile: TenantProfile | null;
  oldSlugs: OldSlug[];
  subscription: Subscription | null;
  logo?: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

async function load(id: string): Promise<Data | null> {
  const [tenants, profile, old, sub] = await Promise.all([
    loadTenants(id),
    supabase.from("tenant_profiles").select("*").eq("tenant_id", id).maybeSingle<TenantProfile>(),
    supabase
      .from("tenant_old_slugs")
      .select("slug, retired_at, redirects_until")
      .eq("tenant_id", id)
      .order("retired_at", { ascending: false })
      .returns<OldSlug[]>(),
    supabase
      .from("tenant_subscriptions")
      .select(
        "provider, billing_interval, seats, status, current_period_end, cancel_at_period_end, plans(name)",
      )
      .eq("tenant_id", id)
      .maybeSingle<Subscription>(),
  ]);
  const tenant = tenants[0];
  if (!tenant) return null;
  if (profile.error) throw profile.error;
  if (old.error) throw old.error;
  if (sub.error) throw sub.error;
  const path = profile.data?.logo_path;
  const signed = path
    ? (await supabase.storage.from("logos").createSignedUrl(path, 3600)).data
    : null;
  return {
    tenant,
    profile: profile.data,
    oldSlugs: old.data,
    subscription: sub.data,
    logo: signed?.signedUrl,
  };
}

interface Subscription {
  provider: "polar" | "transfer";
  billing_interval: "month" | "year";
  seats: number;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  /** null: a package that is no longer sold, hidden from people without hq.plans.manage. */
  plans: { name: string } | null;
}

/** /firmalar/:tenantId — everything HQ knows about one firm and may do to it, and the way into its panel. */
export function TenantDetailPage() {
  const { tenantId = "" } = useParams();
  // A new firm starts empty, so the actions never point at the one before it.
  return <Firm key={tenantId} tenantId={tenantId} />;
}

function Firm({ tenantId }: { tenantId: string }) {
  const hq = useHq();
  const revision = useFirmRevision();
  const allowed = hq.permissions.has("hq.tenants.view");
  const [data, setData] = useState<Data | null>();
  const [failed, setFailed] = useState(false);
  const name = data?.tenant.name;
  // The list the person came from, with its view and filters.
  const list = (useLocation().state as { list?: string } | null)?.list ?? "";

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    load(tenantId).then(
      (d) => {
        if (cancelled) return;
        setData(d);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [allowed, tenantId, revision]);

  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = `${name} | ${before}`;
    return () => {
      document.title = before;
    };
  }, [name]);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to={`/firmalar${list}`}>
        <ArrowLeft />
        Firmalar
      </Link>
    </Button>
  );
  if (!allowed)
    return (
      <Page title="Firma">
        <p className="text-sm text-foreground-muted">Firmaları görüntüleme yetkiniz yok.</p>
      </Page>
    );
  if (!data)
    return (
      <Page title="Firma" actions={back}>
        {failed ? (
          <Alert title="Firma yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
        ) : data === null ? (
          <Alert title="Firma bulunamadı">Bağlantı eski veya hatalı olabilir.</Alert>
        ) : (
          <OverviewSkeleton />
        )}
      </Page>
    );

  const { tenant, profile, logo } = data;
  const status = STATUS[tenant.status];
  const url = `https://${PANEL_HOST}/${tenant.slug}`;
  return (
    <Page
      title={tenant.name}
      lead={<TenantLogo name={tenant.name} src={logo} className="size-12 sm:size-20" />}
      badge={
        <Badge tone={status.tone} dot>
          {status.label}
        </Badge>
      }
      description={
        <>
          {profile?.legal_name && <p>{profile.legal_name}</p>}
          {tenant.status !== "anonymized" && (
            <div className="flex min-w-0 items-center gap-1 text-[0.8125rem]">
              <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
                {PANEL_HOST}/{tenant.slug}
              </span>
              <CopyButton value={url} label="Panel adresini" />
              <Button asChild variant="ghost" size="icon-sm">
                <a href={url} target="_blank" rel="noreferrer" aria-label="Paneli yeni sekmede aç">
                  <ExternalLink />
                </a>
              </Button>
            </div>
          )}
          {(tenant.careOwner || tenant.tags.length > 0) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
              {tenant.careOwner && <span>Sorumlu: {tenant.careOwner}</span>}
              {tenant.tags.map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
            </div>
          )}
        </>
      }
      actions={
        <>
          {back}
          <Button asChild variant="secondary" size="sm">
            <Link to={`/firmalar/${tenant.id}/denetim`}>Denetim kayıtları</Link>
          </Button>
          {hq.permissions.has("hq.tenants.manage") && tenant.status !== "anonymized" && (
            <StatusButton tenant={tenant} />
          )}
        </>
      }
    >
      {failed && (
        <Alert title="Son bilgiler alınamadı">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <Summary {...data} />
      <Sections {...data} />
    </Page>
  );
}

function days(until: string) {
  return Math.ceil((new Date(until).getTime() - Date.now()) / DAY);
}

/** Where the firm stands today, in one strip. */
function Summary({ tenant, profile, subscription: sub }: Data) {
  const progress = profile && profileProgress(profile);
  const range = EMPLOYEE_RANGES[tenant.employeeRange as keyof typeof EMPLOYEE_RANGES] as
    string | undefined;
  const left = tenant.trialEndsAt ? days(tenant.trialEndsAt) : 0;
  const plan = sub && !ENDED.includes(sub.status) ? sub : null;
  const account: {
    icon: AnimatedIcon;
    tone?: IconTone;
    label: string;
    value: string;
    note: string;
  } =
    tenant.status === "trial"
      ? {
          icon: Hourglass,
          tone: left <= 7 ? "warning" : "neutral",
          label: "Deneme",
          value: left > 0 ? `${left} gün kaldı` : "Süresi doldu",
          note: tenant.trialEndsAt ? `Bitiş ${dateFmt.format(new Date(tenant.trialEndsAt))}` : "",
        }
      : tenant.status === "active"
        ? {
            icon: CreditCard,
            tone: plan?.status === "past_due" ? "warning" : "neutral",
            label: "Abonelik",
            value: plan ? (plan.plans?.name ?? "Eski paket") : "Elle aktifleştirildi",
            note: plan
              ? plan.status === "past_due"
                ? "Ödeme bekleniyor"
                : `${plan.seats} çalışan için`
              : "Ödeme kaydı ve bitiş tarihi yok",
          }
        : {
            icon: tenant.status === "anonymized" ? EyeOff : Lock,
            tone: tenant.status === "anonymized" ? "neutral" : "danger",
            label: "Hesap",
            value: STATUS[tenant.status].label,
            note:
              tenant.status === "locked"
                ? "Yalnızca firma sahibi girebilir"
                : tenant.status === "anonymization_ready"
                  ? "30 günlük kilitli dönem doldu"
                  : "Firma verisi silindi",
          };
  return (
    <Facts label="Firma özeti">
      <Fact {...account} />
      <Fact
        icon={Users}
        label="Panel yetkilisi"
        value={`${tenant.members} kişi`}
        note={range ? `Kayıtta ${range} çalışan` : "Çalışan sayısı bilinmiyor"}
      />
      <Fact
        icon={ClipboardList}
        label="Kurulum"
        value={`${tenant.setupDone} / ${tenant.setupTotal} adım`}
        note={
          tenant.setupDone >= tenant.setupTotal
            ? "Tamamlandı"
            : tenant.setupHidden
              ? "Sahibi listeyi gizledi"
              : `${tenant.setupTotal - tenant.setupDone} adım kaldı`
        }
        part={tenant.setupDone / tenant.setupTotal}
      />
      <Fact
        icon={House}
        label="Firma profili"
        value={progress ? `${progress.done} / ${progress.total} bilgi` : "Yok"}
        note={
          !progress
            ? "Profil bulunmuyor"
            : progress.done >= progress.total
              ? "Tamamlandı"
              : `${progress.total - progress.done} bilgi girilmedi`
        }
        part={progress ? progress.done / progress.total : undefined}
      />
    </Facts>
  );
}

const TABS = [
  "genel",
  "abonelik",
  "takip",
  "iletisim",
  "kullanim",
  "bilgiler",
  "destek",
  "guvenlik",
  "gecmis",
] as const;

/** The open section stays in the address (?bolum=), so a link and the back button keep it. */
function Sections(data: Data) {
  const { tenant, profile, oldSlugs } = data;
  const [query, setQuery] = useSearchParams();
  const { state } = useLocation();
  // A locked firm's panel lets nobody in; an anonymized one has no profile.
  const live = tenant.status === "trial" || tenant.status === "active";
  const { permissions } = useHq();
  const tickets =
    tenant.status !== "anonymized" &&
    (permissions.has("hq.support.view") || permissions.has("hq.support.manage"));
  const shown: Record<(typeof TABS)[number], boolean> = {
    genel: true,
    abonelik: tenant.status !== "anonymized",
    takip: tenant.status !== "anonymized",
    iletisim: tenant.status !== "anonymized",
    kullanim: tenant.status !== "anonymized",
    bilgiler: Boolean(profile),
    destek: live || tickets,
    guvenlik: true,
    gecmis: true,
  };
  const tabs = TABS.filter((t) => shown[t]);
  const tab = tabs.find((t) => t === query.get("bolum")) ?? "genel";
  return (
    <Tabs
      value={tab}
      onValueChange={(t) => setQuery(t === "genel" ? {} : { bolum: t }, { replace: true, state })}
    >
      <TabsList aria-label="Firma bölümleri">
        <TabsTrigger value="genel" icon={<LayoutDashboard />}>
          Genel
        </TabsTrigger>
        {shown.abonelik && (
          <TabsTrigger value="abonelik" icon={<CreditCard />}>
            Abonelik
          </TabsTrigger>
        )}
        {shown.takip && (
          <TabsTrigger value="takip" icon={<CalendarCheck />}>
            Takip
          </TabsTrigger>
        )}
        {shown.iletisim && (
          <TabsTrigger value="iletisim" icon={<Mail />}>
            İletişim
          </TabsTrigger>
        )}
        {tenant.status !== "anonymized" && (
          <TabsTrigger value="kullanim" icon={<ChartColumn />}>
            Kullanım
          </TabsTrigger>
        )}
        {profile && (
          <TabsTrigger value="bilgiler" icon={<House />}>
            Firma bilgileri
          </TabsTrigger>
        )}
        {shown.destek && (
          <TabsTrigger value="destek" icon={<Headphones />}>
            Destek
          </TabsTrigger>
        )}
        <TabsTrigger value="guvenlik" icon={<ShieldCheck />}>
          Güvenlik ve veri
        </TabsTrigger>
        <TabsTrigger value="gecmis" icon={<FileClock />}>
          Zaman çizelgesi
        </TabsTrigger>
      </TabsList>
      <TabsContent value="genel" className="flex flex-col gap-4">
        <HealthBlock tenant={tenant} />
        <General {...data} />
      </TabsContent>
      <TabsContent value="abonelik">
        <TenantBilling tenant={tenant} />
      </TabsContent>
      <TabsContent value="takip">
        <TenantCare tenant={tenant} />
      </TabsContent>
      <TabsContent value="iletisim">
        <TenantMail tenant={tenant} />
      </TabsContent>
      <TabsContent value="kullanim">
        <TenantUsage tenantId={tenant.id} />
      </TabsContent>
      {profile && (
        <TabsContent value="bilgiler" className="flex flex-col gap-4">
          <p className="text-sm text-foreground-muted">
            Bu bilgileri firma kendi panelinde girer ve yalnızca firma değiştirir. Son güncelleme:{" "}
            {dateTimeFmt.format(new Date(profile.updated_at))}
          </p>
          <TenantProfileDetails profile={profile} />
          {oldSlugs.length > 0 && <OldSlugs slugs={oldSlugs} />}
        </TabsContent>
      )}
      {shown.destek && (
        <TabsContent value="destek" className="flex flex-col gap-4">
          {tickets && <TenantTickets tenantId={tenant.id} />}
          {live && <SupportAccessCard tenantId={tenant.id} tenantName={tenant.name} />}
        </TabsContent>
      )}
      <TabsContent value="guvenlik">
        <TenantSecurity tenant={tenant} />
      </TabsContent>
      <TabsContent value="gecmis">
        <TenantTimeline tenant={tenant} />
      </TabsContent>
    </Tabs>
  );
}

function General({ tenant, subscription: sub }: Data) {
  const state = sub && SUBSCRIPTION_STATUS[sub.status];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Block title="Hesap" icon={CircleUserRound} bodyClassName={blockBodyClass}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Item label="Firma sahibi">{tenant.ownerName}</Item>
          <Item label="Sahibin e-postası">
            {tenant.ownerEmail ? (
              <a href={`mailto:${tenant.ownerEmail}`} className={linkClass}>
                {tenant.ownerEmail}
              </a>
            ) : (
              "Yok"
            )}
            {tenant.personalEmail && (
              <span className="block text-[0.8125rem] font-normal text-warning">
                Kişisel e-posta ile kayıt
              </span>
            )}
          </Item>
          <Item label="Sektör">
            {tenant.sector
              ? (SECTORS[tenant.sector as keyof typeof SECTORS] ?? tenant.sector)
              : "Bilinmiyor"}
          </Item>
          <Item label="E-posta alan adı">{tenant.emailDomain ?? "Bilinmiyor"}</Item>
          <Item label="Kayıt tarihi">{dateFmt.format(new Date(tenant.createdAt))}</Item>
          <Item label="Deneme bitişi">
            {tenant.trialEndsAt ? dateFmt.format(new Date(tenant.trialEndsAt)) : "Yok"}
          </Item>
        </dl>
      </Block>
      <div className="flex min-w-0 flex-col gap-4">
        <Block
          title="Abonelik"
          icon={CreditCard}
          action={
            state && (
              <Badge tone={state.tone} dot>
                {state.label}
              </Badge>
            )
          }
          bodyClassName={blockBodyClass}
        >
          {sub ? (
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Item label="Ödeme yolu">{sub.provider === "polar" ? "Kart" : "Havale"}</Item>
              <Item label="Paket">{sub.plans?.name ?? "Artık satılmayan bir paket"}</Item>
              <Item label="Çalışan hakkı">{sub.seats} kişi</Item>
              <Item label="Ödeme dönemi">
                {sub.billing_interval === "year" ? "Yıllık" : "Aylık"}
              </Item>
              <Item label={sub.cancel_at_period_end ? "Bitiş" : "Dönem sonu"}>
                {sub.current_period_end
                  ? dateFmt.format(new Date(sub.current_period_end))
                  : "Bilinmiyor"}
                {sub.cancel_at_period_end && !ENDED.includes(sub.status) && (
                  <span className="block text-[0.8125rem] font-normal text-warning">
                    {sub.provider === "polar" ? "Firma iptal etti, bu" : "Yenilenmeyecek, bu"}{" "}
                    tarihte sona erer
                  </span>
                )}
              </Item>
            </dl>
          ) : (
            <p className="text-sm text-foreground-muted">Firma paket satın almadı.</p>
          )}
          {tenant.status !== "anonymized" && (
            <p className="text-sm">
              <Link to="?bolum=abonelik" replace className={linkClass}>
                Ödemeler ve modüller
              </Link>
            </p>
          )}
        </Block>
        <TenantActions tenant={tenant} />
      </div>
    </div>
  );
}

function OldSlugs({ slugs }: { slugs: OldSlug[] }) {
  return (
    <Block title="Eski panel adresleri" icon={Link2}>
      <Rows>
        {slugs.map((o) => (
          <Row
            key={o.slug}
            title={<span className="font-mono text-[0.8125rem]">{o.slug}</span>}
            detail={`${dateFmt.format(new Date(o.retired_at))} tarihinde bırakıldı, ${
              new Date(o.redirects_until).getTime() > Date.now()
                ? `${dateFmt.format(new Date(o.redirects_until))} tarihine kadar yönlenir`
                : "yönlendirme bitti"
            }`}
          />
        ))}
      </Rows>
    </Block>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className="text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
