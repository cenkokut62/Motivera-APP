import {
  Alert,
  Badge,
  cn,
  type BadgeTone,
  DataTable,
  Page,
  columnHelper,
  facetFilter,
} from "@motivera/ui";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

type Status = "trial" | "active" | "locked" | "anonymization_ready" | "anonymized";

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: Status;
  trialEndsAt: string | null;
  createdAt: string;
  ownerName: string;
  ownerEmail: string;
  members: number;
  /** Panel setup checklist (PR U3): steps done, of total; hidden by the owner. */
  setupDone: number;
  setupTotal: number;
  setupHidden: boolean;
  emailDomain: string | null;
  personalEmail: boolean;
  employeeRange: string | null;
  sector: string | null;
}

export const STATUS: Record<Status, { label: string; tone: BadgeTone }> = {
  trial: { label: "Deneme", tone: "accent" },
  active: { label: "Aktif", tone: "success" },
  locked: { label: "Kilitli", tone: "danger" },
  anonymization_ready: { label: "Anonimleştirmeye hazır", tone: "warning" },
  anonymized: { label: "Anonimleştirildi", tone: "neutral" },
};

export const PANEL_HOST = "panel.motivera.app";
export const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "9 gün kaldı" / "Süresi doldu"; whole days, rounded up. */
function trialLeft(endsAt: string | null) {
  if (!endsAt) return null;
  const days = Math.ceil((new Date(endsAt).getTime() - Date.now()) / DAY);
  return days > 0 ? `${days} gün kaldı` : "Süresi doldu";
}

/** Every tenant, or the one with this id. */
export async function loadTenants(id?: string): Promise<Tenant[]> {
  const list = supabase
    .from("tenants")
    .select("id, name, slug, status, trial_ends_at, created_at, owner_user_id");
  const [tenants, signups, members, setup, companies] = await Promise.all([
    id ? list.eq("id", id) : list,
    // Phone stays out: the list needs only the domain flag (doc §14.4).
    supabase
      .from("tenant_signups")
      .select("tenant_id, email_domain, is_personal_email, employee_range, sector"),
    supabase.from("tenant_members").select("tenant_id"),
    supabase.rpc("hq_setup_progress"),
    // The firm keeps its sector current in the profile; the signup answer is the fallback.
    supabase.from("tenant_profiles").select("tenant_id, sector"),
  ]);
  if (tenants.error) throw tenants.error;
  const ownerIds = [
    ...new Set((tenants.data ?? []).flatMap((t) => t.owner_user_id ?? [])),
  ] as string[];
  const { data: profiles, error } = ownerIds.length
    ? await supabase
        .from("user_profiles")
        .select("user_id, email, full_name")
        .in("user_id", ownerIds)
    : { data: [], error: null };
  if (error) throw error;
  const profileById = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const signupById = new Map((signups.data ?? []).map((s) => [s.tenant_id, s]));
  const sectorById = new Map((companies.data ?? []).map((c) => [c.tenant_id, c.sector]));
  type Setup = { tenant_id: string; done: number; total: number; hidden_at: string | null };
  const setupById = new Map(((setup.data ?? []) as Setup[]).map((s) => [s.tenant_id, s]));
  const memberCount = new Map<string, number>();
  for (const m of members.data ?? [])
    memberCount.set(m.tenant_id, (memberCount.get(m.tenant_id) ?? 0) + 1);
  return (tenants.data ?? []).map((t) => {
    const owner = profileById.get(t.owner_user_id);
    const signup = signupById.get(t.id);
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status as Status,
      trialEndsAt: t.trial_ends_at,
      createdAt: t.created_at,
      ownerName:
        t.status === "anonymized" ? "Silindi" : (owner?.full_name ?? owner?.email ?? "Bilinmiyor"),
      ownerEmail: owner?.email ?? "",
      members: memberCount.get(t.id) ?? 0,
      setupDone: setupById.get(t.id)?.done ?? 0,
      setupTotal: setupById.get(t.id)?.total ?? 6,
      setupHidden: Boolean(setupById.get(t.id)?.hidden_at),
      emailDomain: signup?.email_domain ?? null,
      personalEmail: signup?.is_personal_email ?? false,
      employeeRange: signup?.employee_range ?? null,
      sector: sectorById.get(t.id) ?? signup?.sector ?? null,
    };
  });
}

/** /firmalar — every tenant with its lifecycle status; a row opens the firm. */
export function TenantsPage() {
  const hq = useHq();
  const [tenants, setTenants] = useState<Tenant[] | undefined>();
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    loadTenants().then(
      (t) => {
        if (cancelled) return;
        setTenants(t);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows after every change
  }, [hq]);

  const columns = useMemo(() => {
    const h = columnHelper<Tenant>();
    return [
      h.accessor("name", {
        header: "Firma",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <Link
              to={`/firmalar/${t.id}`}
              className="flex max-w-80 min-w-56 flex-col rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="truncate font-medium text-foreground hover:underline">{t.name}</span>
              <span className="truncate text-[0.8125rem] text-foreground-muted">
                {PANEL_HOST}/{t.slug}
              </span>
            </Link>
          );
        },
      }),
      h.accessor("status", {
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ row }) => <StatusCell tenant={row.original} />,
      }),
      h.accessor("ownerName", {
        header: "Firma sahibi",
        sortFn: "text",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="flex min-w-48 flex-col">
              <span className="truncate text-foreground">{t.ownerName}</span>
              <span className="flex items-center gap-1.5 truncate text-[0.8125rem] text-foreground-muted">
                {t.ownerEmail}
                {t.personalEmail && <Badge tone="warning">Kişisel e-posta</Badge>}
              </span>
            </div>
          );
        },
      }),
      h.accessor("setupDone", {
        header: "Kurulum",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <span
              className="flex items-center gap-2 whitespace-nowrap"
              title={t.setupHidden ? "Firma sahibi kurulum listesini gizledi" : undefined}
            >
              <span aria-hidden className="flex gap-0.5">
                {Array.from({ length: t.setupTotal }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1.5 w-3 rounded-full",
                      i < t.setupDone ? "bg-primary" : "bg-border",
                    )}
                  />
                ))}
              </span>
              <span className="text-[0.8125rem] text-foreground-muted tabular-nums">
                {t.setupDone}/{t.setupTotal}
                {t.setupHidden && " · gizli"}
              </span>
            </span>
          );
        },
      }),
      h.accessor("members", {
        header: "Yetkili",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor("createdAt", {
        header: "Kayıt",
        sortFn: "datetime",
        sortDescFirst: true,
        cell: ({ getValue }) => (
          <span className="text-[0.8125rem] whitespace-nowrap text-foreground-muted tabular-nums">
            {dateFmt.format(new Date(getValue()))}
          </span>
        ),
      }),
    ];
  }, []);

  const counts = tenants && {
    trial: tenants.filter((t) => t.status === "trial").length,
    locked: tenants.filter((t) => t.status === "locked").length,
  };

  return (
    <Page
      title="Firmalar"
      description={
        tenants && counts
          ? `${tenants.length} firma; ${counts.trial} denemede, ${counts.locked} kilitli.`
          : "Kayıtlı firmalar ve abonelik durumları."
      }
    >
      {failed && (
        <Alert title="Firmalar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <DataTable
        caption="Firmalar"
        data={tenants ?? NO_TENANTS}
        loading={!tenants && !failed}
        columns={columns}
        getRowId={(t) => t.id}
        initialSort={{ id: "createdAt", desc: true }}
        onRowClick={(t, e) => {
          const to = `/firmalar/${t.id}`;
          if (e.metaKey || e.ctrlKey) window.open(to, "_blank");
          else void navigate(to);
        }}
        search={SEARCH}
        filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
        empty={{
          illustration: "people",
          title: "Henüz firma yok",
          description: "Tanıtım sitesinden kayıt olan firmalar burada listelenir.",
        }}
      />
    </Page>
  );
}

const NO_TENANTS: Tenant[] = [];
const SEARCH = {
  placeholder: "Firma, adres veya e-posta ara",
  text: (t: Tenant) => `${t.name} ${t.slug} ${t.ownerName} ${t.ownerEmail}`,
};
const STATUS_OPTIONS = Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }));

function StatusCell({ tenant }: { tenant: Tenant }) {
  const s = STATUS[tenant.status];
  const left = tenant.status === "trial" ? trialLeft(tenant.trialEndsAt) : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge tone={s.tone} dot>
        {s.label}
      </Badge>
      {left && <span className="text-[0.75rem] text-foreground-muted tabular-nums">{left}</span>}
    </div>
  );
}
