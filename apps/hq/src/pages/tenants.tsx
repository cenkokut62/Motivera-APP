import {
  type FilterParams,
  HEALTH_LEVEL,
  HEALTH_REASONS,
  SECTORS,
  SUBSCRIPTION_STATUS,
  TENANT_VIEWS,
  readListFilters,
  tlText,
  writeListFilters,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  cn,
  type BadgeTone,
  DataTable,
  type DataTableFilter,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  columnHelper,
  facetFilter,
  formatKurus,
  rangeFilter,
  toast,
} from "@motivera/ui";
import { downloadCsv } from "@motivera/ui/csv";
import {
  ClipboardList,
  CreditCard,
  Download,
  EyeOff,
  Hourglass,
  House,
  Lock,
  TriangleAlert,
} from "@motivera/ui/icons";
import { TenantLogo } from "@motivera/ui/tenant-profile";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { useFirmRevision, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { type Bulk, BulkButtons, BulkWindow } from "./tenant-bulk";
import { InviteFirm, OpenInvites } from "./tenant-invites";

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
  /** People with an open personnel card. */
  employees: number;
  planId: string | null;
  plan: string | null;
  /** Polar state of the subscription; null without one. */
  subscription: string | null;
  /** Kuruş a month at today's package price; null when nothing is paid. */
  monthly: number | null;
  lastActivityAt: string | null;
  /** Key of HEALTH_LEVEL; null for an anonymized firm. */
  health: string | null;
  /** Keys of HEALTH_REASONS, worst first. */
  healthReasons: string[];
  /** Who of HQ looks after the firm. */
  careOwnerId: string | null;
  careOwner: string | null;
  tags: string[];
  /** null: no permission for support tickets. */
  openTickets: number | null;
  logoPath: string | null;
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

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: Status;
  trial_ends_at: string | null;
  created_at: string;
  owner_name: string | null;
  owner_email: string | null;
  email_domain: string | null;
  personal_email: boolean;
  employee_range: string | null;
  sector: string | null;
  logo_path: string | null;
  members: number;
  employees: number;
  setup_done: number;
  setup_total: number;
  setup_hidden: boolean;
  plan_id: string | null;
  plan: string | null;
  subscription: string | null;
  monthly: number | null;
  last_activity_at: string | null;
  health: string | null;
  health_reasons: string[];
  care_owner_id: string | null;
  care_owner: string | null;
  tags: string[];
  open_tickets: number | null;
}

/** Every tenant, or the one with this id. */
export async function loadTenants(id?: string): Promise<Tenant[]> {
  const { data, error } = await supabase.rpc("hq_tenants", { p_tenant_id: id ?? null });
  if (error) throw error;
  return (data as TenantRow[]).map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    status: t.status,
    trialEndsAt: t.trial_ends_at,
    createdAt: t.created_at,
    ownerName: t.status === "anonymized" ? "Silindi" : (t.owner_name ?? "Bilinmiyor"),
    ownerEmail: t.owner_email ?? "",
    members: t.members,
    employees: t.employees,
    planId: t.plan_id,
    plan: t.plan,
    subscription: t.subscription,
    monthly: t.monthly,
    lastActivityAt: t.last_activity_at,
    health: t.health,
    healthReasons: t.health_reasons,
    careOwnerId: t.care_owner_id,
    careOwner: t.care_owner,
    tags: t.tags,
    openTickets: t.open_tickets,
    logoPath: t.logo_path,
    setupDone: t.setup_done,
    setupTotal: t.setup_total,
    setupHidden: t.setup_hidden,
    emailDomain: t.email_domain,
    personalEmail: t.personal_email,
    employeeRange: t.employee_range,
    sector: t.sector,
  }));
}

/** Signed addresses of the logos by path; a missing one falls back to the initial. */
async function loadLogos(tenants: Tenant[]): Promise<Map<string, string>> {
  const paths = tenants.flatMap((t) => t.logoPath ?? []);
  if (!paths.length) return new Map();
  const { data } = await supabase.storage.from("logos").createSignedUrls(paths, 3600);
  return new Map(
    (data ?? []).flatMap((f) => (f.path && f.signedUrl ? [[f.path, f.signedUrl]] : [])),
  );
}

const VIEW_ICONS: Record<string, ReactNode> = {
  tumu: <House />,
  riskli: <TriangleAlert />,
  "deneme-bitiyor": <Hourglass />,
  "odeme-alinamadi": <CreditCard />,
  "kurulum-yarim": <ClipboardList />,
  kilitli: <Lock />,
  anonimlestirme: <EyeOff />,
};
const EMPTY_VIEW: Record<string, string> = {
  riskli: "Riskli firma yok.",
  "deneme-bitiyor": "Önümüzdeki 7 gün içinde denemesi biten firma yok.",
  "odeme-alinamadi": "Ödemesi alınamayan abonelik yok.",
  "kurulum-yarim": "Denemedeki ve aktif firmaların hepsi kurulumu bitirdi.",
  kilitli: "Kilitli firma yok.",
  anonimlestirme: "Anonimleştirme onayı bekleyen firma yok.",
};
const FILTER_PARAMS: FilterParams = {
  durum: { column: "status" },
  saglik: { column: "health" },
  paket: { column: "plan" },
  sektor: { column: "sector" },
  sorumlu: { column: "careOwner" },
  etiket: { column: "tags" },
  eposta: { column: "emailKind" },
  calisan: { column: "employees", range: true },
  kayit: { column: "createdAt", range: true },
};
/** The running package; an ended subscription is none. */
const hasPlan = (t: Tenant) => ["active", "trialing", "past_due"].includes(t.subscription ?? "");
function planKey(t: Tenant): string {
  if (hasPlan(t)) return t.planId ?? "old";
  return t.status === "active" ? "manual" : "none";
}
function planLabel(t: Tenant): string {
  if (hasPlan(t)) return t.plan ?? "Eski paket";
  return t.status === "active" ? "Elle aktif" : "Paketsiz";
}
const sectorLabel = (s: string | null) =>
  s ? (SECTORS[s as keyof typeof SECTORS] ?? s) : "Bilinmiyor";

/** yyyy-mm-dd in local time, what the date filter compares. */
export function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function daysAgo(iso: string) {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(iso))) / DAY);
  return days <= 0 ? "Bugün" : days === 1 ? "Dün" : `${days} gün önce`;
}

/** /firmalar — every tenant with its lifecycle status; a row opens the firm. */
export function TenantsPage() {
  const hq = useHq();
  const revision = useFirmRevision();
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const allowed = hq.permissions.has("hq.tenants.view");
  const [tenants, setTenants] = useState<Tenant[] | undefined>();
  const [logos, setLogos] = useState<Map<string, string>>(NO_LOGOS);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  const { search } = useLocation();
  const { view, setView, tableKey, initialFilters, onFiltersChange } = useListAddress();

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    loadTenants().then(
      (t) => {
        if (cancelled) return;
        setTenants(t);
        setFailed(false);
        void loadLogos(t).then((l) => !cancelled && setLogos(l));
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows after every change, also a colleague's
  }, [allowed, revision]);

  const withTickets = tenants?.some((t) => t.openTickets !== null) ?? false;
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
              state={{ list: search }}
              className="flex max-w-80 min-w-56 items-center gap-3 rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span aria-hidden>
                <TenantLogo
                  name={t.name}
                  src={t.logoPath ? logos.get(t.logoPath) : undefined}
                  className="size-9 rounded-[8px] p-1 text-base"
                />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground hover:underline">
                  {t.name}
                </span>
                <span className="truncate text-[0.8125rem] text-foreground-muted">
                  {PANEL_HOST}/{t.slug}
                </span>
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
      h.accessor((t) => t.health ?? "none", {
        id: "health",
        header: "Sağlık",
        filterFn: facetFilter,
        // Worst first when sorted down.
        sortFn: (a, b) => healthRank(a.original) - healthRank(b.original),
        sortDescFirst: true,
        cell: ({ row }) => <HealthCell tenant={row.original} />,
      }),
      h.accessor(planKey, {
        id: "plan",
        header: "Paket",
        filterFn: facetFilter,
        sortFn: (a, b) => planLabel(a.original).localeCompare(planLabel(b.original), "tr-TR"),
        cell: ({ row }) => {
          const t = row.original;
          const late = t.subscription === "past_due" && SUBSCRIPTION_STATUS.past_due;
          return (
            <div className="flex flex-col items-start gap-1 whitespace-nowrap">
              <span className={hasPlan(t) ? "text-foreground" : "text-foreground-muted"}>
                {planLabel(t)}
              </span>
              {late && <Badge tone={late.tone}>{late.label}</Badge>}
            </div>
          );
        },
      }),
      h.accessor("employees", {
        header: "Çalışan",
        filterFn: rangeFilter,
        sortDescFirst: true,
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor((t) => t.monthly ?? undefined, {
        id: "monthly",
        header: "Aylık gelir",
        sortDescFirst: true,
        sortUndefined: "last",
        cell: ({ row }) => (
          <Muted value={row.original.monthly === null ? null : formatKurus(row.original.monthly)} />
        ),
      }),
      h.accessor((t) => t.lastActivityAt ?? undefined, {
        id: "lastActivityAt",
        header: "Son hareket",
        sortDescFirst: true,
        sortUndefined: "last",
        cell: ({ row }) => {
          const at = row.original.lastActivityAt;
          return at ? (
            <time dateTime={at} title={dateFmt.format(new Date(at))} className="whitespace-nowrap">
              {daysAgo(at)}
            </time>
          ) : (
            <Muted value={null} />
          );
        },
      }),
      ...(withTickets
        ? [
            h.accessor((t) => t.openTickets ?? 0, {
              id: "openTickets",
              header: "Açık destek",
              sortDescFirst: true,
              cell: ({ row }) => (
                <Muted value={row.original.openTickets ? String(row.original.openTickets) : null} />
              ),
            }),
          ]
        : []),
      h.accessor((t) => t.careOwnerId ?? "none", {
        id: "careOwner",
        header: "HQ sorumlusu",
        filterFn: facetFilter,
        sortFn: (a, b) =>
          (a.original.careOwner ?? "").localeCompare(b.original.careOwner ?? "", "tr-TR"),
        cell: ({ row }) => <Muted value={row.original.careOwner} />,
      }),
      h.accessor("tags", {
        header: "Etiket",
        enableSorting: false,
        filterFn: facetFilter,
        cell: ({ row }) =>
          row.original.tags.length ? (
            <span className="flex max-w-56 flex-wrap gap-1">
              {row.original.tags.map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
            </span>
          ) : (
            <Muted value={null} />
          ),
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
      h.accessor((t) => t.sector ?? "none", {
        id: "sector",
        header: "Sektör",
        filterFn: facetFilter,
        sortFn: (a, b) =>
          sectorLabel(a.original.sector).localeCompare(sectorLabel(b.original.sector), "tr-TR"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{sectorLabel(row.original.sector)}</span>
        ),
      }),
      h.accessor((t) => (t.personalEmail ? "personal" : "company"), {
        id: "emailKind",
        header: "E-posta türü",
        filterFn: facetFilter,
        cell: ({ row }) => (row.original.personalEmail ? "Kişisel" : "Kurumsal"),
      }),
      h.accessor("members", {
        header: "Yetkili",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor((t) => localDay(t.createdAt), {
        id: "createdAt",
        header: "Kayıt",
        filterFn: rangeFilter,
        sortFn: (a, b) => a.original.createdAt.localeCompare(b.original.createdAt),
        sortDescFirst: true,
        cell: ({ row }) => (
          <span className="text-[0.8125rem] whitespace-nowrap text-foreground-muted tabular-nums">
            {dateFmt.format(new Date(row.original.createdAt))}
          </span>
        ),
      }),
    ];
  }, [logos, withTickets, search]);

  const filters = useMemo<DataTableFilter[]>(() => {
    const all = tenants ?? NO_TENANTS;
    const unique = (pairs: [string, string][]) =>
      [...new Map(pairs)]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label, "tr-TR"));
    return [
      { column: "status", title: "Durum", options: STATUS_OPTIONS },
      { column: "health", title: "Sağlık", options: HEALTH_OPTIONS },
      {
        column: "plan",
        title: "Paket",
        options: unique(all.map((t) => [planKey(t), planLabel(t)])),
      },
      {
        column: "sector",
        title: "Sektör",
        options: unique(all.map((t) => [t.sector ?? "none", sectorLabel(t.sector)])),
      },
      {
        column: "careOwner",
        title: "Sorumlu",
        options: unique(all.map((t) => [t.careOwnerId ?? "none", t.careOwner ?? "Kimse"])),
      },
      {
        column: "tags",
        title: "Etiket",
        options: unique(all.flatMap((t) => t.tags.map((g): [string, string] => [g, g]))),
      },
      {
        column: "emailKind",
        title: "E-posta",
        options: [
          { value: "company", label: "Kurumsal" },
          { value: "personal", label: "Kişisel" },
        ],
      },
    ];
  }, [tenants]);

  const knownTags = useMemo(() => [...new Set((tenants ?? []).flatMap((t) => t.tags))], [tenants]);
  const byView = useMemo(() => {
    const now = Date.now();
    return Object.fromEntries(
      Object.entries(TENANT_VIEWS).map(([key, v]) => [
        key,
        (tenants ?? NO_TENANTS).filter((t) => v.match(t, now)),
      ]),
    );
  }, [tenants]);

  if (!allowed)
    return (
      <Page title="Firmalar">
        <p className="text-sm text-foreground-muted">Firmaları görüntüleme yetkiniz yok.</p>
      </Page>
    );
  return (
    <Page
      title="Firmalar"
      description="Kayıtlı firmalar, abonelikleri ve paneli kullanımları."
      actions={<InviteFirm />}
    >
      {failed && (
        <Alert title="Firmalar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <OpenInvites />
      <Tabs value={view} onValueChange={setView}>
        <TabsList aria-label="Hazır görünümler">
          {Object.entries(TENANT_VIEWS).map(([key, v]) => (
            <TabsTrigger key={key} value={key} icon={VIEW_ICONS[key]}>
              {v.label}
              {tenants && (
                <span className="text-[0.8125rem] font-normal text-foreground-muted tabular-nums">
                  {byView[key]!.length}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={view}>
          <DataTable
            key={tableKey}
            caption={view === "tumu" ? "Firmalar" : `Firmalar: ${TENANT_VIEWS[view]!.label}`}
            data={byView[view]!}
            loading={!tenants && !failed}
            columns={columns}
            getRowId={(t) => t.id}
            initialSort={{ id: "createdAt", desc: true }}
            hiddenColumns={HIDDEN}
            storageKey={`motivera:table:hq:${hq.userId}:firmalar`}
            initialFilters={initialFilters}
            onFiltersChange={onFiltersChange}
            onRowClick={(t, e) => {
              const to = `/firmalar/${t.id}`;
              if (e.metaKey || e.ctrlKey) window.open(to, "_blank");
              else void navigate(to, { state: { list: search } });
            }}
            live
            selection={
              BULK_KEYS.some((k) => hq.permissions.has(k))
                ? {
                    label: (t) => t.name,
                    canSelect: (t) => t.status !== "anonymized",
                    bar: (firms, clear) => (
                      <BulkButtons
                        firms={firms}
                        onOpen={(kind) => setBulk({ kind, firms, clear })}
                      />
                    ),
                  }
                : undefined
            }
            search={SEARCH}
            filters={filters}
            columnFilters={COLUMN_FILTERS}
            toolbar={(rows) => <CsvButton rows={rows} />}
            empty={
              view === "tumu"
                ? {
                    illustration: "people",
                    title: "Henüz firma yok",
                    description: "Kayıt olan ve daveti kabul eden firmalar burada listelenir.",
                  }
                : {
                    illustration: "people",
                    title: "Bu görünümde firma yok",
                    description: EMPTY_VIEW[view],
                  }
            }
          />
        </TabsContent>
      </Tabs>
      {bulk && <BulkWindow bulk={bulk} knownTags={knownTags} onClose={() => setBulk(null)} />}
    </Page>
  );
}

/** The view and the filters live in the address, so a link, a reload and the back button keep them. */
function useListAddress() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("gorunum") ?? "tumu";
  const view = Object.hasOwn(TENANT_VIEWS, asked) ? asked : "tumu";
  const written = useRef(params.toString());
  const filters = useRef(readListFilters(params, FILTER_PARAMS));
  const [table, setTable] = useState({ key: 0, initial: filters.current });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const write = (nextView: string) => {
    clearTimeout(timer.current);
    const next = writeListFilters(filters.current, FILTER_PARAMS);
    if (nextView !== "tumu") next.set("gorunum", nextView);
    if (next.toString() === written.current) return;
    written.current = next.toString();
    setParams(next, { replace: true });
  };
  const latest = useRef(() => {});
  latest.current = () => write(view);

  // The address changed from outside (menu link, back button): the table starts over from it.
  useEffect(() => {
    if (params.toString() === written.current) return;
    clearTimeout(timer.current);
    written.current = params.toString();
    filters.current = readListFilters(params, FILTER_PARAMS);
    setTable((t) => ({ key: t.key + 1, initial: filters.current }));
  }, [params]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onFiltersChange = useCallback((next: typeof filters.current) => {
    filters.current = next;
    clearTimeout(timer.current);
    // Browsers limit how often the address may change; typing waits for a pause.
    timer.current = setTimeout(() => latest.current(), 300);
  }, []);
  return {
    view,
    setView: write,
    tableKey: table.key,
    initialFilters: table.initial,
    onFiltersChange,
  };
}

const CSV_HEADER = [
  "Firma",
  "Panel adresi",
  "Durum",
  "Deneme bitişi",
  "Paket",
  "Aylık gelir (TL)",
  "Çalışan",
  "Panel yetkilisi",
  "Sağlık",
  "Sağlık nedeni",
  "HQ sorumlusu",
  "Etiketler",
  "Son hareket",
  "Açık destek kaydı",
  "Kurulum",
  "Firma sahibi",
  "E-posta",
  "E-posta türü",
  "Sektör",
  "Kayıt tarihi",
];
const csvDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("tr-TR") : "");

/** Downloads the rows on screen, all pages; the download is on record before the file exists. */
function CsvButton({ rows }: { rows: Tenant[] }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    const { error } = await supabase.rpc("hq_log_tenant_list_export", { p_count: rows.length });
    setBusy(false);
    if (error) return toast.error("Dosya hazırlanamadı, tekrar deneyin.");
    downloadCsv(
      `firmalar-${localDay(new Date().toISOString())}.csv`,
      CSV_HEADER,
      rows.map((t) => [
        t.name,
        `${PANEL_HOST}/${t.slug}`,
        STATUS[t.status].label,
        t.status === "trial" ? csvDay(t.trialEndsAt) : "",
        planLabel(t),
        t.monthly === null ? "" : tlText(t.monthly),
        t.employees,
        t.members,
        t.health ? (HEALTH_LEVEL[t.health]?.label ?? "") : "",
        t.healthReasons.map((r) => HEALTH_REASONS[r]?.label ?? r).join(", "),
        t.careOwner ?? "",
        t.tags.join(", "),
        csvDay(t.lastActivityAt),
        t.openTickets,
        `${t.setupDone} / ${t.setupTotal}`,
        t.ownerName,
        t.ownerEmail,
        t.personalEmail ? "Kişisel" : "Kurumsal",
        sectorLabel(t.sector),
        csvDay(t.createdAt),
      ]),
    );
  }
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={busy || !rows.length}
      onClick={() => void download()}
      aria-label="Listeyi CSV olarak indir"
    >
      <Download />
      <span className="hidden sm:inline">{busy ? "Hazırlanıyor…" : "CSV indir"}</span>
    </Button>
  );
}

function Muted({ value }: { value: string | null }) {
  return value === null ? (
    <span className="text-foreground-muted">
      <span aria-hidden>–</span>
      <span className="sr-only">Yok</span>
    </span>
  ) : (
    <span className="whitespace-nowrap tabular-nums">{value}</span>
  );
}

const BULK_KEYS = ["hq.tenants.care", "hq.tenants.mail", "hq.announcements.manage"] as const;
const NO_TENANTS: Tenant[] = [];
const NO_LOGOS = new Map<string, string>();
const HIDDEN = ["sector", "emailKind", "members"];
const COLUMN_FILTERS: DataTableFilter[] = [
  { column: "employees", title: "Çalışan", type: "number" },
  { column: "createdAt", title: "Kayıt", type: "date" },
];
const SEARCH = {
  placeholder: "Firma, adres veya e-posta ara",
  text: (t: Tenant) => `${t.name} ${t.slug} ${t.ownerName} ${t.ownerEmail}`,
};
const STATUS_OPTIONS = Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }));

const HEALTH_OPTIONS = Object.entries(HEALTH_LEVEL).map(([value, l]) => ({
  value,
  label: l.label,
}));
const healthRank = (t: Tenant) => ["good", "watch", "risk"].indexOf(t.health ?? "");

/** The level and its first reason; the firm page lists them all. */
function HealthCell({ tenant }: { tenant: Tenant }) {
  const level = tenant.health && HEALTH_LEVEL[tenant.health];
  if (!level) return <Muted value={null} />;
  const [first, ...rest] = tenant.healthReasons.map((r) => HEALTH_REASONS[r]?.label ?? r);
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge tone={level.tone} dot>
        {level.label}
      </Badge>
      {first && (
        <span className="text-[0.75rem] whitespace-nowrap text-foreground-muted">
          {first}
          {rest.length > 0 && ` +${rest.length}`}
        </span>
      )}
    </div>
  );
}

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
