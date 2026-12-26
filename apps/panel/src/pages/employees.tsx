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
  formatPhone,
  textFilter,
  rangeFilter,
  toast,
} from "@motivera/ui";
import { ListPlus, UserPlus } from "lucide-react";
import { Send, Upload } from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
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
import { type ListField, listFields, listSelect } from "./employee-list-fields";
import { Narrowed } from "./narrowed";
import { supabase } from "../lib/supabase";
import { ACCOUNT_ERRORS, accountPost } from "./account-notice";
import { type OrgData, loadOrg } from "./organization";
import { CustomFieldsDialog } from "./custom-fields";
import { EmployeeImportDialog } from "./employee-import-dialog";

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
): Promise<{ rows: EmployeeRow[]; org: OrgData; fields: ListField[] }> {
  const select = listSelect(listFields(canPersonal));
  const [people, managers, org, panelIds, personal] = await Promise.all([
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
  ]);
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
      department: org.departments.find((d) => d.id === position?.department_id)?.name ?? "",
      location: org.locations.find((l) => l.id === m?.location_id)?.name ?? null,
      manager: boss ? fullName(boss) : null,
      managerSource: (m?.source ?? "top") as ManagerSource,
      status: String(e.status),
      probationEnd: e.probation_end_date as string | null,
      panel: inPanel.has(e.id),
      avatarUrl: avatar(e) && urls.get(avatar(e)!),
      fields: Object.fromEntries(fields.map((f) => [f.key, read(f.personal ? p : e, f.key)])),
    };
  });
  return { rows, org, fields };
}

/** "Bildirimleri gönder": temporary codes for accounts whose notice has not gone out (doc §6). */
function NoticeButton({ panel }: { panel: PanelState }) {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const allowed = panel.permissions.has("members.invite");

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    supabase
      .rpc("unnotified_account_count", { p_tenant_id: panel.tenantId })
      .then(({ data }) => !cancelled && setCount((data as number | null) ?? 0));
    return () => {
      cancelled = true;
    };
  }, [allowed, panel.tenantId, panel.revision]);

  if (!allowed || count === 0) return null;

  async function send() {
    setBusy(true);
    const { status, data } = await accountPost<{
      sent?: number;
      send_failed?: number;
      remaining?: number;
    }>(`/v1/tenants/${encodeURIComponent(panel.slug)}/account-notices`);
    setBusy(false);
    if (data.sent === undefined)
      return toast.error(t("Bildirimler gönderilemedi"), {
        description: ACCOUNT_ERRORS[String(status)] ?? t("Tekrar deneyin."),
      });
    const parts = [t("{count} kişiye geçici kod gönderildi.", { count: data.sent })];
    if (data.send_failed) parts.push(t("{count} gönderim başarısız.", { count: data.send_failed }));
    if (data.remaining)
      parts.push(t("{count} kişi kaldı; tekrar gönderin.", { count: data.remaining }));
    (data.send_failed ? toast.error : toast.success)(t("Bildirimler gönderildi"), {
      description: parts.join(" "),
    });
    panel.refresh();
  }

  return (
    <Button variant="secondary" onClick={send} disabled={busy}>
      <Send />
      {t("Bildirimleri gönder ({count})", { count })}
    </Button>
  );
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

  useEffect(() => {
    let cancelled = false;
    loadEmployees(panel.tenantId, canPersonal).then(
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
  }, [panel.tenantId, panel.revision, canPersonal]);

  return (
    <EmployeesView
      panel={panel}
      rows={data?.rows}
      org={data?.org}
      fields={fields}
      failed={failed}
    />
  );
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

const SEARCH = {
  placeholder: t("Ad, sicil no veya unvan ara"),
  text: (r: EmployeeRow) => `${r.name} ${r.employeeNo} ${r.title}`,
};

function endsWithin(date: string | null | undefined, days: number) {
  if (!date) return false;
  const left = (Date.parse(date) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5;
  return left >= 0 && left <= days;
}

/** The list itself; the dev preview renders it with sample data. */
export function EmployeesView({
  panel,
  rows,
  org,
  fields,
  failed,
}: {
  panel: PanelState;
  rows: EmployeeRow[] | undefined;
  org: OrgData | undefined;
  /** Catalog columns (listFields), already cut to the viewer's permissions. */
  fields: ListField[];
  failed?: boolean;
}) {
  const base = `/${panel.slug}/personel`;
  // From the start page: ?departman=, ?durum=calisan (everyone still here), ?deneme=1 (probation ends in 30 days).
  const [query] = useSearchParams();
  const asked = query.get("departman");
  const probation = query.has("deneme");
  const shownRows = useMemo(
    () =>
      probation && rows
        ? rows.filter((r) => r.status !== "left" && endsWithin(r.probationEnd, 30))
        : rows,
    [rows, probation],
  );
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
            if (f.spec.kind === "phone") return formatPhone(String(v));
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
    ];
  }, [base, fields, labels]);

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
          <NoticeButton panel={panel} />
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
      {probation && shownRows && <Narrowed count={shownRows.length} />}
      <DataTable
        caption={t("Personel")}
        fitViewport
        data={shownRows ?? []}
        // Filters of the address apply when the table starts: a new address, a new table.
        key={query.toString()}
        initialFilters={{
          query: "",
          columns: [
            ...(asked ? [{ id: "department", value: [asked] }] : []),
            ...(query.get("durum") === "calisan"
              ? [{ id: "status", value: Object.keys(STATUS).filter((s) => s !== "left") }]
              : []),
          ],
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
        empty={{
          title: t("Henüz personel yok"),
          description: t(
            "Personel eklemeden önce Organizasyon sayfasında pozisyonları tanımlayın; her çalışan bir pozisyona bağlıdır.",
          ),
          illustration: "people",
          action: addButton || undefined,
        }}
      />
    </Page>
  );
}
