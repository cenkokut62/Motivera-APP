import {
  Alert,
  Avatar,
  Badge,
  Button,
  DataTable,
  Page,
  columnHelper,
  facetFilter,
} from "@motivera/ui";
import { UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { type PanelState, usePanel } from "../lib/panel";
import { type ManagerSource, STATUS, fullName } from "./employee-form";
import { supabase } from "../lib/supabase";
import { loadOrg } from "./organization";

export interface EmployeeRow {
  id: string;
  name: string;
  employeeNo: string;
  title: string;
  department: string;
  location: string | null;
  manager: string | null;
  managerSource: ManagerSource;
  status: string;
  avatarUrl?: string;
}

/** Signed links for private avatar paths (bucket avatars), keyed by path. */
export async function avatarUrls(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data } = await supabase.storage.from("avatars").createSignedUrls(paths, 3600);
  return new Map(
    (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])),
  );
}

async function loadEmployees(tenantId: string): Promise<EmployeeRow[]> {
  const [people, managers, org] = await Promise.all([
    supabase
      .from("employees")
      .select("id, first_name, last_name, employee_no, title, position_id, status, avatar_path")
      .eq("tenant_id", tenantId)
      .order("first_name"),
    supabase
      .from("employee_managers")
      .select("employee_id, manager_employee_id, source, location_id")
      .eq("tenant_id", tenantId),
    loadOrg(tenantId, false),
  ]);
  if (people.error) throw people.error;
  if (managers.error) throw managers.error;
  const list = people.data ?? [];
  const urls = await avatarUrls(list.flatMap((e) => (e.avatar_path ? [e.avatar_path] : [])));
  const byId = new Map(list.map((e) => [e.id, e]));
  const managerOf = new Map((managers.data ?? []).map((m) => [m.employee_id, m]));
  return list.map((e) => {
    const position = org.positions.find((p) => p.id === e.position_id);
    const m = managerOf.get(e.id);
    const boss = m?.manager_employee_id ? byId.get(m.manager_employee_id) : undefined;
    return {
      id: e.id,
      name: fullName(e),
      employeeNo: e.employee_no,
      title: e.title ?? position?.name ?? "",
      department: org.departments.find((d) => d.id === position?.department_id)?.name ?? "",
      location: org.locations.find((l) => l.id === m?.location_id)?.name ?? null,
      manager: boss ? fullName(boss) : null,
      managerSource: (m?.source ?? "top") as ManagerSource,
      status: e.status,
      avatarUrl: e.avatar_path ? urls.get(e.avatar_path) : undefined,
    };
  });
}

/** /:slug/personel — every employee of the tenant (doc §6). */
export function EmployeesPage() {
  const panel = usePanel();
  const [rows, setRows] = useState<EmployeeRow[] | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadEmployees(panel.tenantId).then(
      (r) => {
        if (cancelled) return;
        setRows(r);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every personnel or structure change in the tenant
  }, [panel.tenantId, panel.revision]);

  return <EmployeesView panel={panel} rows={rows} failed={failed} />;
}

const SEARCH = {
  placeholder: "Ad, sicil no veya unvan ara",
  text: (r: EmployeeRow) => `${r.name} ${r.employeeNo} ${r.title}`,
};

/** The list itself; the dev preview renders it with sample data. */
export function EmployeesView({
  panel,
  rows,
  failed,
}: {
  panel: PanelState;
  rows: EmployeeRow[] | undefined;
  failed?: boolean;
}) {
  const base = `/${panel.slug}/personel`;
  const columns = useMemo(() => {
    const h = columnHelper<EmployeeRow>();
    return [
      h.accessor("name", {
        header: "Personel",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => {
          const e = row.original;
          return (
            <Link
              to={`${base}/${e.id}`}
              className="group flex min-w-56 items-center gap-3 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Avatar name={e.name} id={e.id} size={34} src={e.avatarUrl} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground group-hover:underline">
                  {e.name}
                </span>
                <span className="truncate text-[13px] text-foreground-muted tabular-nums">
                  {e.employeeNo}
                  {e.title && ` · ${e.title}`}
                </span>
              </span>
            </Link>
          );
        },
      }),
      h.accessor("department", {
        header: "Departman",
        sortFn: "text",
        filterFn: facetFilter,
      }),
      h.accessor((r) => r.location ?? "", {
        id: "location",
        header: "Lokasyon",
        sortFn: "text",
        cell: ({ row }) =>
          row.original.location ?? <span className="text-foreground-muted">Belirtilmedi</span>,
      }),
      h.accessor((r) => r.manager ?? "", {
        id: "manager",
        header: "Yönetici",
        sortFn: "text",
        cell: ({ row }) => {
          const r = row.original;
          if (r.managerSource === "ambiguous")
            return (
              <Badge tone="warning" dot>
                Belirsiz
              </Badge>
            );
          return r.manager ?? <span className="text-foreground-muted">Yok</span>;
        },
      }),
      h.accessor("status", {
        header: "Durum",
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
    ];
  }, [base]);

  const filters = useMemo(
    () => [
      {
        column: "status",
        title: "Durum",
        options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })),
      },
      {
        column: "department",
        title: "Departman",
        options: [...new Set((rows ?? []).map((r) => r.department))]
          .sort((a, b) => a.localeCompare(b, "tr"))
          .map((d) => ({ value: d, label: d })),
      },
    ],
    [rows],
  );

  const active = rows?.filter((r) => r.status !== "left").length ?? 0;
  const addButton = panel.permissions.has("employees.create") && (
    <Button asChild>
      <Link to={`${base}/yeni`}>
        <UserPlus />
        Personel ekle
      </Link>
    </Button>
  );

  return (
    <Page
      title="Personel"
      description={
        rows
          ? `${active} çalışan${rows.length > active ? `; ${rows.length - active} kişi ayrıldı` : ""}. Departman ve ekip pozisyondan gelir.`
          : "Firmanızdaki çalışanlar, pozisyonları ve yöneticileri."
      }
      actions={addButton}
    >
      {failed && (
        <Alert title="Personel listesi yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      <DataTable
        caption="Personel"
        data={rows ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        loading={!rows && !failed}
        search={SEARCH}
        filters={filters}
        initialSort={{ id: "name" }}
        rowClassName={(r) => (r.status === "left" ? "text-foreground-muted" : undefined)}
        empty={{
          title: "Henüz personel yok",
          description:
            "Personel eklemeden önce Organizasyon sayfasında pozisyonları tanımlayın; her çalışan bir pozisyona bağlıdır.",
          illustration: "people",
          action: addButton || undefined,
        }}
      />
    </Page>
  );
}
