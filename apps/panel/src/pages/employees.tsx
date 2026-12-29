import { downloadCsv } from "@motivera/ui/csv";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  DataTable,
  Page,
  columnHelper,
  type DataTableFilter,
  facetFilter,
  textFilter,
  rangeFilter,
  cn,
  toast,
  PhoneText,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@motivera/ui";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { ListPlus, UserPlus } from "lucide-react";
import { Download, Send, Upload, LogOut, Ellipsis } from "@motivera/ui/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type PanelState, usePanel } from "../lib/panel";
import {
  type Ctx,
  type Key,
  type ManagerSource,
  STATUS,
  allSections,
  customValue,
  fullName,
  isCustom,
} from "./employee-form";
import { type ListFilters, readAddress, writeAddress } from "./employee-address";
import { type ListField, listFields, listSelect } from "./employee-list-fields";
import { Narrowed } from "./narrowed";
import { daysLeft } from "./documents";
import { supabase } from "../lib/supabase";
import { ACCOUNT_ERRORS, accountPost } from "./account-notice";
import { unitPath } from "./org/data";
import { type OrgData, loadOrg } from "./organization";
import { CustomFieldsDialog } from "./custom-fields";
import { EmployeeImportDialog } from "./employee-import-dialog";
import { OffboardDialog } from "./offboard";

export interface EmployeeRow {
  id: string;
  name: string;
  first_name: string;
  last_name: string;
  employeeNo: string;
  title: string;
  department: string;
  location: string | null;
  manager: string | null;
  managerSource: ManagerSource;
  status: string;
  /** May sign in to this tenant's web panel (owner or a role with panel.access). */
  panel: boolean;
  avatarUrl?: string;
  probationEnd?: string | null;
  /** Has an account whose temporary code has not gone out yet. */
  unnotified?: boolean;
  /** Values of the catalog columns (listFields); nothing else is loaded. */
  fields: Partial<Record<Key, string | number | boolean | string[] | null>>;
}

/** Signed links for private avatar paths (bucket avatars), keyed by path. */
export async function avatarUrls(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data } = await supabase.storage.from("avatars").createSignedUrls(paths, 3600);
  return new Map(
    (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
  );
}

type Loaded = Record<string, string | number | null>;

export async function loadEmployees(
  tenantId: string,
  canPersonal: boolean,
  canInvite = false,
): Promise<{ rows: EmployeeRow[]; org: OrgData; fields: ListField[] }> {
  const select = listSelect(listFields(canPersonal));
  const [people, managers, org, panelIds, personal, waiting] = await Promise.all([
    supabase
      .from("employees")
      .select(select.employees)
      .eq("tenant_id", tenantId)
      .order("first_name")
      .returns<(Loaded & { id: string; first_name: string; last_name: string })[]>(),
    supabase
      .from("employee_managers")
      .select("employee_id, manager_employee_id, source, location_id")
      .eq("tenant_id", tenantId),
    loadOrg(tenantId, false),
    supabase.rpc("panel_employee_ids", { p_tenant_id: tenantId }),
    select.personal
      ? supabase
          .from("employee_personal")
          .select(select.personal)
          .eq("tenant_id", tenantId)
          .returns<(Loaded & { employee_id: string })[]>()
      : { data: [], error: null },
    canInvite ? supabase.rpc("unnotified_account_ids", { p_tenant_id: tenantId }) : null,
  ]);
  // Without the answer the list still stands, only the notice figure and buttons stay away.
  const due = waiting?.data ? new Set(waiting.data as string[]) : undefined;
  if (personal.error) throw personal.error;
  const personalOf = new Map((personal.data ?? []).map((p) => [p.employee_id, p]));
  if (people.error) throw people.error;
  if (panelIds.error) throw panelIds.error;
  const inPanel = new Set((panelIds.data as string[] | null) ?? []);
  if (managers.error) throw managers.error;
  const list = people.data ?? [];
  const avatar = (e: Loaded) => (e.avatar_path as string | null) ?? undefined;
  const urls = await avatarUrls(list.flatMap((e) => avatar(e) ?? []));
  const byId = new Map(list.map((e) => [e.id, e]));
  const managerOf = new Map((managers.data ?? []).map((m) => [m.employee_id, m]));
  // Columns now include the tenant's custom fields, known once the organization data is in.
  const fields = listFields(canPersonal, allSections(org));
  const read = (row: Loaded | undefined, k: Key) =>
    isCustom(k) ? customValue(row as never, k) : (row?.[k] ?? null);
  const rows = list.map((e): EmployeeRow => {
    const position = org.positions.find((p) => p.id === e.position_id);
    const m = managerOf.get(e.id);
    const boss = m?.manager_employee_id ? byId.get(m.manager_employee_id) : undefined;
    const p = personalOf.get(e.id);
    return {
      id: e.id,
      name: fullName(e),
      first_name: e.first_name,
      last_name: e.last_name,
      employeeNo: String(e.employee_no),
      title: (e.title as string | null) ?? position?.name ?? "",
      department: unitPath(org.departments, position?.department_id),
      location: org.locations.find((l) => l.id === m?.location_id)?.name ?? null,
      manager: boss ? fullName(boss) : null,
      managerSource: (m?.source ?? "top") as ManagerSource,
      status: String(e.status),
      probationEnd: e.probation_end_date as string | null,
      panel: inPanel.has(e.id),
      avatarUrl: avatar(e) && urls.get(avatar(e)!),
      unnotified: due?.has(e.id),
      fields: Object.fromEntries(fields.map((f) => [f.key, read(f.personal ? p : e, f.key)])),
    };
  });
  return { rows, org, fields };
}

/** People per call: the server mails them one by one, and the bar moves after each call. */
const CHUNK = 5;

/** Sends the sign-in notice to these people and tells what happened. */
async function sendNotices(panel: PanelState, ids: string[], done: (count: number) => void) {
  const total = { sent: 0, send_failed: 0, no_email: 0 };
  let handled = 0;
  let failure: string | undefined;
  while (handled < ids.length) {
    if (handled) await new Promise((r) => setTimeout(r, 600));
    const chunk = ids.slice(handled, handled + CHUNK);
    const { status, data } = await accountPost<Partial<typeof total>>(
      `/v1/tenants/${encodeURIComponent(panel.slug)}/account-notices`,
      { ids: chunk },
    );
    if (data.sent === undefined) {
      failure = ACCOUNT_ERRORS[String(status)] ?? t("Tekrar deneyin.");
      break;
    }
    total.sent += data.sent;
    total.send_failed += data.send_failed ?? 0;
    total.no_email += data.no_email ?? 0;
    handled += chunk.length;
    done(handled);
  }
  const parts = [];
  if (total.sent || !failure)
    parts.push(t("{count} kişiye geçici kod gönderildi.", { count: total.sent }));
  if (total.send_failed) parts.push(t("{count} gönderim başarısız.", { count: total.send_failed }));
  if (total.no_email)
    parts.push(t("{count} kişinin e-posta adresi yok.", { count: total.no_email }));
  if (handled < ids.length)
    parts.push(
      t("{count} kişi kaldı; tekrar gönderin.", { count: ids.length - handled }),
      failure!,
    );
  const bad = total.send_failed > 0 || handled < ids.length;
  (bad ? toast.error : toast.success)(
    handled || !failure ? t("Bildirimler gönderildi") : t("Bildirimler gönderilemedi"),
    { description: parts.join(" ") },
  );
  panel.refresh();
}

/** /:slug/personel — every employee of the tenant (doc §6). */
export function EmployeesPage() {
  const panel = usePanel();
  const [data, setData] = useState<
    { rows: EmployeeRow[]; org: OrgData; fields: ListField[] } | undefined
  >();
  const [failed, setFailed] = useState(false);
  const canPersonal = panel.permissions.has("employees.personal.view");
  const fields = useMemo(() => data?.fields ?? listFields(canPersonal), [data, canPersonal]);

  const canInvite = panel.permissions.has("members.invite");

  useEffect(() => {
    let cancelled = false;
    loadEmployees(panel.tenantId, canPersonal, canInvite).then(
      (r) => {
        if (cancelled) return;
        setData(r);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every personnel or structure change in the tenant
  }, [panel.tenantId, panel.revision, canPersonal, canInvite]);

  return (
    <EmployeesView
      panel={panel}
      rows={data?.rows}
      org={data?.org}
      fields={fields}
      failed={failed}
      sendNotices={canInvite ? (ids, done) => sendNotices(panel, ids, done) : undefined}
    />
  );
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

const SEARCH = {
  placeholder: t("Ad, sicil no veya unvan ara"),
  text: (r: EmployeeRow) => `${r.name} ${r.employeeNo} ${r.title}`,
};

function endsWithin(date: string | null | undefined, days: number) {
  const left = daysLeft(date ?? null);
  return left !== null && left >= 0 && left <= days;
}

function exportRows(rows: EmployeeRow[]) {
  downloadCsv(
    "personel.csv",
    [t("Personel"), t("Sicil no"), t("Unvan"), t("Departman"), t("Lokasyon"), t("Yönetici")],
    rows.map((r) => [r.name, r.employeeNo, r.title, r.department, r.location, r.manager]),
  );
}

/** The list itself; the dev preview renders it with sample data. */
export function EmployeesView({
  panel,
  rows,
  org,
  fields,
  failed,
  sendNotices,
}: {
  panel: PanelState;
  rows: EmployeeRow[] | undefined;
  org: OrgData | undefined;
  /** Catalog columns (listFields), already cut to the viewer's permissions. */
  fields: ListField[];
  failed?: boolean;
  /** Sends the notice to these people, telling how many are done. Without it there is no such action. */
  sendNotices?: (ids: string[], done: (count: number) => void) => Promise<void>;
}) {
  const base = `/${panel.slug}/personel`;
  const [leaver, setLeaver] = useState<EmployeeRow>();
  const mayExit =
    panel.permissions.has("employees.edit") && panel.permissions.has("employees.offboard");
  // The list's filters live in the address, so a filtered list can be shared (and the start page can ask one):
  // ?departman=, ?durum=calisan (everyone still here), ?lokasyon=, ?panel=, ?ara=, ?deneme=1, ?bildirim=1.
  const [query, setQuery] = useSearchParams();
  const address = query.toString();
  // A new address from outside starts the table again; what the table wrote itself does not.
  const written = useRef(address);
  const [seen, setSeen] = useState({ address, version: 0 });
  if (seen.address !== address)
    setSeen({ address, version: seen.version + (written.current === address ? 0 : 1) });
  const probation = query.has("deneme");
  const waiting = query.has("bildirim");
  const shownRows = useMemo(
    () =>
      rows?.filter(
        (r) =>
          (!probation || (r.status !== "left" && endsWithin(r.probationEnd, 30))) &&
          (!waiting || r.unnotified),
      ),
    [rows, probation, waiting],
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A write still waiting must not undo a newer address or follow the reader to another page.
  useEffect(() => () => clearTimeout(timer.current), [address]);
  const save = useCallback(
    (filters: ListFilters) => {
      clearTimeout(timer.current);
      const next = writeAddress(new URLSearchParams(address), filters);
      if (next.toString() === address) return;
      // Typing writes once it rests: browsers limit how often the address may change.
      timer.current = setTimeout(() => {
        written.current = next.toString();
        setQuery(next, { replace: true });
      }, 300);
    },
    [address, setQuery],
  );
  const [sending, setSending] = useState<{ done: number; total: number }>();
  async function send(chosen: EmployeeRow[]) {
    const total = chosen.length;
    setSending({ done: 0, total });
    try {
      await sendNotices!(
        chosen.map((r) => r.id),
        (done) => setSending({ done, total }),
      );
    } finally {
      setSending(undefined);
    }
  }
  // Choices of the catalog's select fields, as the card labels them.
  const labels = useMemo(() => {
    const ctx = {
      form: {},
      isNew: false,
      data: {
        employee: null,
        personal: null,
        manager: null,
        people: rows ?? [],
        org: org ?? {
          organizations: [],
          locations: [],
          departments: [],
          teams: [],
          positions: [],
          salaryBands: [],
          costCenters: [],
          workCalendars: [],
          people: [],
          customFields: [],
          filled: null,
        },
      },
    } as unknown as Ctx;
    return new Map(fields.map((f) => [f.key, new Map(f.spec.options?.(ctx) ?? [])]));
  }, [fields, rows, org]);

  const columns = useMemo(() => {
    const h = columnHelper<EmployeeRow>();
    const catalog = fields.map((f) => {
      const choices = labels.get(f.key);
      return h.accessor(
        (r) => {
          const v = r.fields[f.key];
          if (v == null || v === "") return "";
          if (Array.isArray(v)) return v.join(", ");
          return f.type === "select" ? (choices?.get(String(v)) ?? String(v)) : v;
        },
        {
          id: f.key,
          header: f.label,
          sortFn:
            f.type === "date" ? "alphanumeric" : f.type === "number" ? "alphanumeric" : "text",
          filterFn:
            f.type === "select" ? facetFilter : f.type === "text" ? textFilter : rangeFilter,
          cell: ({ getValue }) => {
            const v = getValue();
            if (v === "") return <span className="text-foreground-muted">—</span>;
            if (f.type === "date") return dateFmt.format(new Date(`${v}T00:00:00`));
            if (f.spec.kind === "phone") return <PhoneText value={String(v)} />;
            return String(v);
          },
        },
      );
    });
    return [
      h.accessor("name", {
        header: t("Personel"),
        enableHiding: false,
        sortFn: "text",
        filterFn: textFilter,
        cell: ({ row }) => {
          const e = row.original;
          return (
            <Link
              to={`${base}/${e.id}`}
              className="group flex min-w-56 items-center gap-3 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Avatar name={e.name} id={e.id} size={38} src={e.avatarUrl} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground group-hover:underline">
                  {e.name}
                </span>
                {e.title && (
                  <span className="truncate text-[0.8125rem] text-foreground-muted">{e.title}</span>
                )}
              </span>
            </Link>
          );
        },
      }),
      h.accessor("employeeNo", {
        header: t("Sicil no"),
        sortFn: "alphanumeric",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor("department", {
        header: t("Departman"),
        sortFn: "text",
        filterFn: facetFilter,
      }),
      h.accessor((r) => r.location ?? "", {
        id: "location",
        header: t("Lokasyon"),
        sortFn: "text",
        filterFn: facetFilter,
        cell: ({ row }) =>
          row.original.location ?? (
            <span className="text-foreground-muted">{t("Belirtilmedi")}</span>
          ),
      }),
      h.accessor((r) => r.manager ?? "", {
        id: "manager",
        header: t("Yönetici"),
        sortFn: "text",
        filterFn: textFilter,
        cell: ({ row }) => {
          const r = row.original;
          if (r.managerSource === "ambiguous")
            return (
              <Badge tone="warning" dot>
                {t("Belirsiz")}
              </Badge>
            );
          return r.manager ?? <span className="text-foreground-muted">{t("Yok")}</span>;
        },
      }),
      h.accessor((r) => (r.panel ? "yes" : "no"), {
        id: "panel",
        header: t("Panel"),
        filterFn: facetFilter,
        cell: ({ row }) =>
          row.original.panel ? (
            <Badge tone="success" dot>
              {t("Girer")}
            </Badge>
          ) : (
            <span className="text-foreground-muted">{t("Yalnızca mobil")}</span>
          ),
      }),
      h.accessor("status", {
        header: t("Durum"),
        filterFn: facetFilter,
        cell: ({ row }) => {
          const s = STATUS[row.original.status];
          return s ? (
            <Badge tone={s.tone} dot>
              {s.label}
            </Badge>
          ) : null;
        },
      }),
      ...catalog,
      ...(mayExit
        ? [
            h.display({
              id: "actions",
              header: () => <span className="sr-only">{t("İşlemler")}</span>,
              enableHiding: false,
              cell: ({ row }) =>
                row.original.status === "left" || row.original.status === "leaving" ? null : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("{name} için işlemler", { name: row.original.name })}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem tone="danger" onSelect={() => setLeaver(row.original)}>
                        <LogOut />
                        {t("İşten ayır")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ),
            }),
          ]
        : []),
    ];
  }, [base, fields, labels, mayExit]);

  const filters = useMemo(() => {
    const facet = (column: string, title: string, values: string[]): DataTableFilter => ({
      column,
      title,
      options: [...new Set(values.filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "tr"))
        .map((v) => ({ value: v, label: v })),
    });
    const status: DataTableFilter = {
      column: "status",
      title: t("Durum"),
      options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })),
    };
    const panelAccess: DataTableFilter = {
      column: "panel",
      title: t("Panel erişimi"),
      options: [
        { value: "yes", label: t("Panele girebilenler") },
        { value: "no", label: t("Yalnızca mobil") },
      ],
    };
    const department = facet(
      "department",
      t("Departman"),
      (rows ?? []).map((r) => r.department),
    );
    return {
      toolbar: [status, panelAccess, department],
      columns: [
        { column: "name", title: t("Personel"), type: "text" as const },
        department,
        facet(
          "location",
          t("Lokasyon"),
          (rows ?? []).map((r) => r.location ?? ""),
        ),
        { column: "manager", title: t("Yönetici"), type: "text" as const },
        panelAccess,
        status,
        ...fields.map((f): DataTableFilter =>
          f.type === "select"
            ? {
                column: f.key,
                title: f.label,
                options: [...(labels.get(f.key)?.entries() ?? [])]
                  // Of 245 countries only those somebody has.
                  .filter(
                    ([v]) => f.spec.kind !== "country" || rows?.some((r) => r.fields[f.key] === v),
                  )
                  .map(([, l]) => ({ value: l, label: l })),
              }
            : { column: f.key, title: f.label, type: f.type },
        ),
      ],
    };
  }, [rows, fields, labels]);

  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // The BFF opens cards with accounts: both rights, as for "Personel ekle" (doc §6).
  const canImport =
    panel.permissions.has("employees.create") && panel.permissions.has("members.invite");
  const active = rows?.filter((r) => r.status !== "left").length ?? 0;
  const fieldsButton = panel.permissions.has("employees.fields.manage") && (
    <Button variant="secondary" onClick={() => setFieldsOpen(true)} disabled={!org}>
      <ListPlus />
      {t("Kart alanları")}
    </Button>
  );
  const addButton = panel.permissions.has("employees.create") && (
    <Button asChild>
      <Link to={`${base}/yeni`}>
        <UserPlus />
        {t("Personel ekle")}
      </Link>
    </Button>
  );

  const here = rows?.filter((r) => r.status !== "left") ?? [];
  const due = here.filter((r) => r.unnotified);
  const figures = [
    {
      to: "durum=calisan",
      on: !probation && !waiting && !query.has("panel") && query.get("durum") === "calisan",
      label: t("Aktif çalışan"),
      value: here.length,
    },
    {
      to: "deneme=1",
      on: probation,
      label: t("Denemesi 30 günde biten"),
      value: here.filter((r) => endsWithin(r.probationEnd, 30)).length,
    },
    {
      to: "durum=calisan&panel=yes",
      on: query.get("panel") === "yes",
      label: t("Panele girebilen"),
      value: here.filter((r) => r.panel).length,
    },
    ...(rows?.some((r) => r.unnotified !== undefined)
      ? [{ to: "bildirim=1", on: waiting, label: t("Bildirim bekleyen"), value: due.length }]
      : []),
  ];

  return (
    <Page
      title={t("Personel")}
      description={
        rows
          ? t("{count} çalışan{x}. Departman ve ekip pozisyondan gelir.", {
              count: active,
              x:
                rows.length > active
                  ? t("; {count} kişi ayrıldı", { count: rows.length - active })
                  : "",
            })
          : t("Firmanızdaki çalışanlar, pozisyonları ve yöneticileri.")
      }
      actions={
        <>
          {sendNotices && due.length > 0 && (
            <Button variant="secondary" onClick={() => void send(due)} disabled={!!sending}>
              <Send />
              {t("Bildirimleri gönder ({count})", { count: due.length })}
            </Button>
          )}
          {fieldsButton}
          {canImport && (
            <Button
              variant="secondary"
              onClick={() => setImportOpen(true)}
              disabled={!org || !rows}
            >
              <Upload />
              {t("Excel'den aktar")}
            </Button>
          )}
          {addButton}
        </>
      }
    >
      {org && rows && (
        <EmployeeImportDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          panel={panel}
          org={org}
          people={rows}
        />
      )}
      <CustomFieldsDialog
        open={fieldsOpen}
        org={org}
        tenantId={panel.tenantId}
        onClose={() => setFieldsOpen(false)}
        onSaved={panel.refresh}
      />
      {failed && (
        <Alert title={t("Personel listesi yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {rows && rows.length > 0 && (
        <ul className="grid grid-cols-2 gap-y-6 border-y border-border py-5 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none lg:divide-x lg:divide-border">
          {figures.map((f) => {
            const on = f.on;
            return (
              <li key={f.to} className="min-w-0 pr-4 lg:px-8 lg:first:pl-0">
                {/* A second click shows everyone again. */}
                <Link
                  to={on ? base : `${base}?${f.to}`}
                  aria-current={on ? "true" : undefined}
                  className="group flex h-full flex-col justify-between gap-1 rounded-control"
                >
                  <span
                    className={cn(
                      "text-sm group-hover:text-foreground",
                      on ? "font-medium text-primary" : "text-foreground-muted",
                    )}
                  >
                    {f.label}
                  </span>
                  <span className="font-heading text-4xl font-semibold tracking-tight tabular-nums">
                    <SlidingNumber number={f.value} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {(probation || waiting) && shownRows && <Narrowed count={shownRows.length} />}
      {sending && (
        <div className="flex flex-col gap-1.5" role="status">
          <span className="text-sm">{t("Bildirim gönderiliyor: {done} / {total}", sending)}</span>
          <span className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
            <span
              className="block h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${(sending.done / sending.total) * 100}%` }}
            />
          </span>
        </div>
      )}
      <DataTable
        caption={t("Personel")}
        flush
        resizable
        data={shownRows ?? []}
        key={seen.version}
        onFiltersChange={save}
        initialFilters={readAddress(query)}
        selection={{
          label: (r) => r.name,
          bar: (chosen, clear) => {
            const due = chosen.filter((r) => r.unnotified);
            return (
              <>
                <Button variant="secondary" size="sm" onClick={() => exportRows(chosen)}>
                  <Download />
                  {t("Excel'e aktar")}
                </Button>
                {sendNotices && due.length > 0 && (
                  <Button
                    size="sm"
                    disabled={!!sending}
                    onClick={() => {
                      clear();
                      void send(due);
                    }}
                  >
                    <Send />
                    {t("Bildirim gönder ({count})", { count: due.length })}
                  </Button>
                )}
              </>
            );
          },
        }}
        columns={columns}
        getRowId={(r) => r.id}
        loading={!rows && !failed}
        search={SEARCH}
        filters={filters.toolbar}
        columnFilters={filters.columns}
        hiddenColumns={fields.map((f) => f.key)}
        storageKey={`motivera:table:${panel.tenantId}:${panel.userId}:personel`}
        initialSort={{ id: "name" }}
        rowClassName={(r) => (r.status === "left" ? "text-foreground-muted" : undefined)}
        empty={
          (probation || waiting) && rows?.length
            ? { title: t("Bu görünümde kimse yok"), illustration: "clear" as const }
            : {
                title: t("Henüz personel yok"),
                description: t(
                  "Personel eklemeden önce Organizasyon sayfasında pozisyonları tanımlayın; her çalışan bir pozisyona bağlıdır.",
                ),
                illustration: "people",
                action: addButton || undefined,
              }
        }
      />
      {leaver && (
        <OffboardDialog
          person={{ id: leaver.id, name: leaver.name }}
          onClose={(changed) => {
            setLeaver(undefined);
            if (changed) panel.refresh();
          }}
        />
      )}
    </Page>
  );
}
