import { EMPLOYEE_RANGES, type TenantProfile } from "@motivera/shared";
import { Alert, Badge, Button, Page } from "@motivera/ui";
import {
  CopyButton,
  TenantLogo,
  TenantProfileDetails,
  profileProgress,
} from "@motivera/ui/tenant-profile";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { SupportAccessCard } from "./support-access";
import { PANEL_HOST, STATUS, type Tenant, loadTenants } from "./tenants";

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
  logo?: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

async function load(id: string): Promise<Data | null> {
  const [tenants, profile, old] = await Promise.all([
    loadTenants(id),
    supabase.from("tenant_profiles").select("*").eq("tenant_id", id).maybeSingle<TenantProfile>(),
    supabase
      .from("tenant_old_slugs")
      .select("slug, retired_at, redirects_until")
      .eq("tenant_id", id)
      .order("retired_at", { ascending: false })
      .returns<OldSlug[]>(),
  ]);
  const tenant = tenants[0];
  if (!tenant) return null;
  if (profile.error) throw profile.error;
  if (old.error) throw old.error;
  const path = profile.data?.logo_path;
  const signed = path
    ? (await supabase.storage.from("logos").createSignedUrl(path, 3600)).data
    : null;
  return { tenant, profile: profile.data, oldSlugs: old.data, logo: signed?.signedUrl };
}

/** /firmalar/:tenantId — everything HQ knows about one firm, read only, and the way into its panel. Status changes stay in the list's side panel. */
export function TenantDetailPage() {
  const hq = useHq();
  const { tenantId = "" } = useParams();
  const allowed = hq.permissions.has("hq.tenants.view");
  const [data, setData] = useState<Data | null>();
  const [failed, setFailed] = useState(false);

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
  }, [allowed, tenantId, hq.revision]);

  if (!allowed)
    return (
      <Page title="Firma profili">
        <p className="text-sm text-foreground-muted">Firmaları görüntüleme yetkiniz yok.</p>
      </Page>
    );

  return (
    <Page
      title="Firma profili"
      description="Firmanın kendi girdiği bilgiler ve hesap durumu. Bilgileri yalnızca firma değiştirir."
      actions={
        data && (
          <Button asChild variant="secondary" size="sm">
            <Link to={`/firmalar/${tenantId}/denetim`}>Denetim kayıtları</Link>
          </Button>
        )
      }
    >
      <Link to="/firmalar" className={`${linkClass} self-start text-sm`}>
        Firmalara dön
      </Link>
      {failed && (
        <Alert title="Firma yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {data === null && <Alert title="Firma bulunamadı">Bağlantı eski veya hatalı olabilir.</Alert>}
      {data && <Detail {...data} />}
    </Page>
  );
}

function Detail({ tenant, profile, oldSlugs, logo }: Data) {
  const status = STATUS[tenant.status];
  const progress = profile && profileProgress(profile);
  const url = `https://${PANEL_HOST}/${tenant.slug}`;
  return (
    <>
      <section
        aria-label="Hesap"
        className="flex flex-col gap-6 rounded-card border border-border bg-background p-5 shadow-shell sm:p-7"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <TenantLogo name={tenant.name} src={logo} className="size-24" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h2 className="font-heading text-[1.375rem] leading-tight font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
                {tenant.name}
              </h2>
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
            </div>
            {profile?.legal_name && (
              <p className="text-sm text-foreground-muted">{profile.legal_name}</p>
            )}
            <p className="flex min-w-0 items-center gap-1 font-mono text-[0.8125rem]">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {PANEL_HOST}/{tenant.slug}
              </span>
              <CopyButton value={url} label="Panel adresini" />
              <Button asChild variant="ghost" size="icon-sm">
                <a href={url} target="_blank" rel="noreferrer" aria-label="Paneli yeni sekmede aç">
                  <ExternalLink className="size-4" />
                </a>
              </Button>
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-t border-border pt-5 lg:grid-cols-4">
          <Item label="Firma sahibi" note={tenant.ownerEmail}>
            {tenant.ownerName}
          </Item>
          <Item label="Kayıt tarihi">{dateFmt.format(new Date(tenant.createdAt))}</Item>
          <Item label="Deneme bitişi">
            {tenant.trialEndsAt ? dateFmt.format(new Date(tenant.trialEndsAt)) : "Yok"}
          </Item>
          <Item label="Panel üyeleri">{tenant.members} kişi</Item>
          <Item label="Kayıttaki çalışan sayısı">
            {EMPLOYEE_RANGES[tenant.employeeRange as keyof typeof EMPLOYEE_RANGES] ?? "Bilinmiyor"}
          </Item>
          <Item label="Kurulum">
            {tenant.setupDone}/{tenant.setupTotal} adım
          </Item>
          <Item label="Profil doluluğu">
            {progress ? `${progress.done}/${progress.total} bilgi` : "Profil yok"}
          </Item>
          <Item label="Son güncelleme">
            {profile ? dateTimeFmt.format(new Date(profile.updated_at)) : "Yok"}
          </Item>
        </dl>
      </section>
      {(tenant.status === "trial" || tenant.status === "active") && (
        <SupportAccessCard tenantId={tenant.id} tenantName={tenant.name} />
      )}
      {oldSlugs.length > 0 && (
        <section
          aria-labelledby="eski-adresler"
          className="flex flex-col gap-3 rounded-card border border-border bg-background p-5 sm:p-6"
        >
          <h2 id="eski-adresler" className="font-heading text-base font-semibold">
            Eski panel adresleri
          </h2>
          <ul className="flex flex-col gap-2">
            {oldSlugs.map((o) => {
              const live = new Date(o.redirects_until).getTime() > Date.now();
              return (
                <li key={o.slug} className="flex flex-wrap justify-between gap-x-4 text-sm">
                  <span className="font-mono text-[0.8125rem] [overflow-wrap:anywhere]">
                    {o.slug}
                  </span>
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {dateFmt.format(new Date(o.retired_at))} tarihinde bırakıldı,{" "}
                    {live
                      ? `${dateFmt.format(new Date(o.redirects_until))} tarihine kadar yönlenir`
                      : "yönlendirme bitti"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {profile && <TenantProfileDetails profile={profile} />}
    </>
  );
}

function Item({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className="text-sm font-medium [overflow-wrap:anywhere]">
        {children}
        {note && (
          <span className="block text-[0.8125rem] font-normal text-foreground-muted">{note}</span>
        )}
      </dd>
    </div>
  );
}
