import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  columnHelper,
  toast,
} from "@motivera/ui";
import { ListChecks } from "lucide-react";
import { Ellipsis, MapPin, PencilLine, Plus, Trash2, Upload } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { CardListsDialog } from "./card-lists";
import { OrgImportDialog } from "./org-import-dialog";
import { staffing } from "./org-chart/layout";
import { OrgChart } from "./org-chart/org-chart";

interface Named {
  id: string;
  name: string;
}
export interface OrgData {
  organizations: Named[];
  locations: (Named & { organization_id: string })[];
  departments: (Named & { organization_id: string; manager_employee_id?: string | null })[];
  /** Cards the department head is picked from; empty when the viewer lacks employees.view. */
  people: Named[];
  teams: (Named & { department_id: string })[];
  positions: Position[];
  /** Tenant lists the card picks from (PR 2.2b-1). */
  salaryBands: Named[];
  costCenters: Named[];
  workCalendars: Named[];
  /** The tenant's own card fields (PR 2.2b-2), in display order. */
  customFields: CustomField[];
  /** People holding each position (not left); null when the viewer lacks employees.view. */
  filled: Record<string, number> | null;
}
export interface CustomField {
  id: string;
  label: string;
  kind: "text" | "number" | "date" | "select" | "multi" | "boolean" | "person";
  options: string[] | null;
  /** Stored with personal data (employees.personal.*), else with work data. */
  personal: boolean;
  organization_id: string | null;
  department_id: string | null;
  listable: boolean;
  position: number;
}
export interface Position extends Named {
  department_id: string;
  team_id: string | null;
  location_id: string | null;
  parent_position_id: string | null;
  /** Planned staff count; null = no limit. Several employees can hold one position. */
  headcount: number | null;
}

type Kind = "organization" | "location" | "department" | "team" | "position";
const TABLE = {
  organization: "organizations",
  location: "locations",
  department: "departments",
  team: "teams",
  position: "positions",
} as const;
const NOUN: Record<Kind, string> = {
  organization: "Organizasyon",
  location: "Lokasyon",
  department: "Departman",
  team: "Ekip",
  position: "Pozisyon",
};
// What still points at a record when the database refuses to delete it (23503).
const IN_USE: Record<Kind, string> = {
  organization: "Önce bu organizasyondaki departmanları ve lokasyonları silin.",
  location: "Bu lokasyonda pozisyon var. Önce pozisyonların lokasyonunu değiştirin.",
  department: "Önce bu departmandaki pozisyonları ve ekipleri silin.",
  team: "Bu ekipte pozisyon var. Önce pozisyonların ekibini değiştirin.",
  position: "Bu pozisyonda personel var. Önce personelin pozisyonunu değiştirin.",
};
const DELETE_LABEL: Record<Kind, string> = {
  organization: "Organizasyonu sil",
  location: "Lokasyonu sil",
  department: "Departmanı sil",
  team: "Ekibi sil",
  position: "Pozisyonu sil",
};
const NONE = "none";

function writeError(kind: Kind, error: { code?: string; message: string }) {
  if (error.code === "23505")
    return `Bu adla bir ${NOUN[kind].toLocaleLowerCase("tr-TR")} zaten var.`;
  if (error.code === "23503") return IN_USE[kind];
  if (error.code === "P0001") return error.message;
  return "Değişiklik kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.";
}

export async function loadOrg(tenantId: string, withStaff: boolean): Promise<OrgData> {
  const q = (t: string, cols: string) =>
    supabase.from(t).select(cols).eq("tenant_id", tenantId).order("name");
  const res = await Promise.all([
    q("organizations", "id, name"),
    q("locations", "id, name, organization_id"),
    q("departments", "id, name, organization_id, manager_employee_id"),
    q("teams", "id, name, department_id"),
    q("positions", "id, name, department_id, team_id, location_id, parent_position_id, headcount"),
    q("salary_bands", "id, name"),
    q("cost_centers", "id, name"),
    q("work_calendars", "id, name"),
    supabase
      .from("custom_fields")
      .select(
        "id, label, kind, options, personal, organization_id, department_id, listable, position",
      )
      .eq("tenant_id", tenantId)
      .order("position")
      .order("created_at"),
  ]);
  const failed = res.find((r) => r.error);
  if (failed) throw failed.error;
  const [
    organizations,
    locations,
    departments,
    teams,
    positions,
    salaryBands,
    costCenters,
    workCalendars,
    customFields,
  ] = res.map((r) => r.data ?? []);
  let filled: Record<string, number> | null = null;
  let people: Named[] = [];
  if (withStaff) {
    const staff = await supabase
      .from("employees")
      .select("id, first_name, last_name, position_id")
      .eq("tenant_id", tenantId)
      .neq("status", "left");
    if (staff.error) throw staff.error;
    filled = {};
    for (const e of staff.data ?? []) filled[e.position_id] = (filled[e.position_id] ?? 0) + 1;
    people = (staff.data ?? []).map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}` }));
  }
  return {
    organizations,
    locations,
    departments,
    teams,
    positions,
    salaryBands,
    costCenters,
    workCalendars,
    customFields,
    people,
    filled,
  } as unknown as OrgData;
}

/** /:slug/organizasyon — organizations, locations, departments, teams and positions (doc §4). */
export function OrganizationPage() {
  const panel = usePanel();
  const [data, setData] = useState<OrgData | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadOrg(panel.tenantId, panel.permissions.has("employees.view")).then(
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
    // revision grows on every structure change in the tenant
  }, [panel.tenantId, panel.revision, panel.permissions]);

  return <OrganizationView panel={panel} data={data} failed={failed} />;
}

type NameEdit = {
  kind: Exclude<Kind, "position">;
  id?: string;
  parentId?: string;
  name: string;
  /** Department only: the head, edited next to the name. */
  managerId?: string | null;
};
type Removal = { kind: Kind; id: string; name: string };

/** The structure screen itself; the dev preview renders it with sample data. */
export function OrganizationView({
  panel,
  data,
  failed,
}: {
  panel: PanelState;
  data: OrgData | undefined;
  failed?: boolean;
}) {
  const canEdit = panel.permissions.has("org.edit");
  const [orgId, setOrgId] = useState<string | null>(null);
  const [deptId, setDeptId] = useState<string | null>(null);
  const [naming, setNaming] = useState<NameEdit | null>(null);
  const [positionEdit, setPositionEdit] = useState<Partial<Position> | null>(null);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [view, setView] = useState<"chart" | "list">("chart");
  const [listsOpen, setListsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const orgs = data?.organizations ?? [];
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];
  const departments = data?.departments.filter((d) => d.organization_id === org?.id) ?? [];
  const locations = data?.locations.filter((l) => l.organization_id === org?.id) ?? [];
  const dept = departments.find((d) => d.id === deptId) ?? departments[0];
  const teams = data?.teams.filter((t) => t.department_id === dept?.id) ?? [];
  const positions = useMemo(
    () => data?.positions.filter((p) => p.department_id === dept?.id) ?? [],
    [data, dept?.id],
  );
  const countIn = (departmentId: string) =>
    data?.positions.filter((p) => p.department_id === departmentId).length ?? 0;

  const columns = useMemo(() => {
    const h = columnHelper<Position>();
    const name = (list: Named[] | undefined, id: string | null) =>
      list?.find((x) => x.id === id)?.name;
    const parentLabel = (id: string | null) => {
      const p = data?.positions.find((x) => x.id === id);
      if (!p) return null;
      const d = p.department_id === dept?.id ? null : name(data?.departments, p.department_id);
      return d ? `${p.name} · ${d}` : p.name;
    };
    return [
      h.accessor("name", {
        header: "Pozisyon",
        enableHiding: false,
        sortFn: "text",
        cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      }),
      h.accessor((p) => name(data?.teams, p.team_id) ?? "", {
        id: "team",
        header: "Ekip",
        sortFn: "text",
        cell: ({ getValue }) =>
          getValue() || <span className="text-foreground-muted">Ekip yok</span>,
      }),
      h.accessor((p) => name(data?.locations, p.location_id) ?? "", {
        id: "location",
        header: "Lokasyon",
        sortFn: "text",
        cell: ({ getValue }) =>
          getValue() || <span className="text-foreground-muted">Belirtilmedi</span>,
      }),
      h.accessor((p) => p.headcount ?? 0, {
        id: "headcount",
        header: "Kadro",
        sortFn: "alphanumeric",
        cell: ({ row }) => {
          const p = row.original;
          const s = staffing(p.headcount, data?.filled ? (data.filled[p.id] ?? 0) : null);
          return (
            <span className={cn("tabular-nums", s.over && "font-medium text-warning")}>
              {s.text}
              {s.over && <span className="sr-only"> (kadro aşıldı)</span>}
            </span>
          );
        },
      }),
      h.accessor((p) => parentLabel(p.parent_position_id) ?? "", {
        id: "parent",
        header: "Bağlı olduğu pozisyon",
        sortFn: "text",
        cell: ({ getValue }) =>
          getValue() || <span className="text-foreground-muted">En üst pozisyon</span>,
      }),
      ...(canEdit
        ? [
            h.display({
              id: "actions",
              header: () => <span className="sr-only">İşlemler</span>,
              enableHiding: false,
              cell: ({ row }) => (
                <RowMenu
                  label={row.original.name}
                  onEdit={() => setPositionEdit(row.original)}
                  onDelete={() =>
                    setRemoving({ kind: "position", id: row.original.id, name: row.original.name })
                  }
                />
              ),
            }),
          ]
        : []),
    ];
  }, [data, dept?.id, canEdit]);

  return (
    <Page
      width="wide"
      title="Organizasyon yapısı"
      description="Departman, ekip, lokasyon ve pozisyonlar. Pozisyon kişiden bağımsızdır: kişi ayrılsa da pozisyon ve bağlı olduğu onay zinciri yerinde kalır."
      actions={
        canEdit &&
        org && (
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">Diğer</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => setNaming({ kind: "location", parentId: org.id, name: "" })}
                >
                  <MapPin />
                  Lokasyon ekle
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setNaming({ kind: "organization", name: "" })}>
                  <Plus />
                  Organizasyon ekle
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setListsOpen(true)}>
                  <ListChecks />
                  Maaş bandı ve masraf merkezleri
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                  <Upload />
                  Excel'den aktar
                </DropdownMenuItem>
                {orgs.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() =>
                        setNaming({ kind: "organization", id: org.id, name: org.name })
                      }
                    >
                      <PencilLine />“{org.name}” adını değiştir
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      tone="danger"
                      onSelect={() =>
                        setRemoving({ kind: "organization", id: org.id, name: org.name })
                      }
                    >
                      <Trash2 />“{org.name}” organizasyonunu sil
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={() => setNaming({ kind: "department", parentId: org.id, name: "" })}>
              <Plus />
              Departman ekle
            </Button>
          </div>
        )
      }
    >
      {failed && (
        <Alert title="Organizasyon yapısı yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}

      {/* One organization is the default: the layer stays out of sight until a second one exists. */}
      {orgs.length > 1 && (
        <div role="group" aria-label="Organizasyon" className="flex flex-wrap gap-2">
          {orgs.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={o.id === org?.id}
              onClick={() => {
                setOrgId(o.id);
                setDeptId(null);
              }}
              className={cn(
                "h-9 rounded-full border px-4 text-sm font-medium transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                o.id === org?.id
                  ? "border-primary bg-accent-soft text-on-accent-soft"
                  : "border-border text-foreground-muted hover:bg-surface-muted hover:text-foreground",
              )}
            >
              {o.name}
            </button>
          ))}
        </div>
      )}

      {data && departments.length > 0 && (
        <div
          role="group"
          aria-label="Görünüm"
          className="flex w-fit rounded-control border border-border p-0.5"
        >
          {(
            [
              ["chart", "Şema"],
              ["list", "Liste"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn(
                "h-8 rounded-[calc(var(--mv-radius-control)-2px)] px-4 text-sm font-medium transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                view === value
                  ? "bg-accent-soft text-on-accent-soft"
                  : "text-foreground-muted hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {data && org && departments.length > 0 && view === "chart" ? (
        <OrgChart
          data={data}
          organizationId={org.id}
          canEdit={canEdit}
          onAddPosition={(id) => setPositionEdit({ department_id: id })}
          onEditPosition={(p) => setPositionEdit(p)}
          onRemovePosition={(p) => setRemoving({ kind: "position", id: p.id, name: p.name })}
          onSaved={panel.refresh}
        />
      ) : data && !org ? (
        // Signup builds no structure (2026-12-16): the firm opens its first organization here.
        <div className="framed py-6">
          <EmptyState
            illustration="people"
            title="Henüz organizasyon yok"
            description="Önce organizasyonu ekleyin; departman, ekip ve pozisyonlar onun altında tanımlanır."
            action={
              canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => setNaming({ kind: "organization", name: "" })}
                >
                  <Plus />
                  İlk organizasyonu ekle
                </Button>
              )
            }
          />
        </div>
      ) : data && departments.length === 0 ? (
        <div className="framed py-6">
          <EmptyState
            illustration="people"
            title="Henüz departman yok"
            description="Departmanları ekleyin, sonra her departmana ekip ve pozisyon tanımlayın."
            action={
              canEdit &&
              org && (
                <Button
                  variant="secondary"
                  onClick={() => setNaming({ kind: "department", parentId: org.id, name: "" })}
                >
                  <Plus />
                  İlk departmanı ekle
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-6 lg:sticky lg:top-6">
            <nav aria-label="Departmanlar" className="flex flex-col gap-1">
              <h2 className="px-3 pb-1 text-xs font-semibold tracking-wide text-foreground-muted uppercase">
                Departmanlar
              </h2>
              {departments.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  aria-current={d.id === dept?.id ? "true" : undefined}
                  onClick={() => setDeptId(d.id)}
                  className={cn(
                    "flex h-10 items-center justify-between gap-3 rounded-control px-3 text-left text-sm transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    d.id === dept?.id
                      ? "bg-accent-soft font-medium text-on-accent-soft"
                      : "hover:bg-surface-muted",
                  )}
                >
                  <span className="truncate">{d.name}</span>
                  <span className="text-xs text-foreground-muted tabular-nums">
                    {countIn(d.id)}
                  </span>
                </button>
              ))}
            </nav>

            <section aria-labelledby="org-locations" className="flex flex-col gap-1">
              <h2
                id="org-locations"
                className="px-3 pb-1 text-xs font-semibold tracking-wide text-foreground-muted uppercase"
              >
                Lokasyonlar
              </h2>
              {locations.length === 0 && (
                <p className="px-3 text-sm text-foreground-muted">
                  Şube veya ofis ekleyince pozisyonlara atayabilirsiniz.
                </p>
              )}
              {locations.map((l) => (
                <div
                  key={l.id}
                  className="flex min-h-10 items-center justify-between gap-2 rounded-control px-3 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MapPin className="size-4 shrink-0 text-foreground-muted" />
                    <span className="truncate">{l.name}</span>
                  </span>
                  {canEdit && (
                    <RowMenu
                      label={l.name}
                      onEdit={() => setNaming({ kind: "location", id: l.id, name: l.name })}
                      onDelete={() => setRemoving({ kind: "location", id: l.id, name: l.name })}
                    />
                  )}
                </div>
              ))}
            </section>
          </div>

          <section aria-labelledby="org-dept" className="flex min-w-0 flex-col gap-5">
            {dept && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2
                      id="org-dept"
                      className="truncate font-heading text-xl font-semibold tracking-[-0.01em]"
                    >
                      {dept.name}
                    </h2>
                    {canEdit && (
                      <RowMenu
                        label={dept.name}
                        onEdit={() =>
                          setNaming({
                            kind: "department",
                            id: dept.id,
                            name: dept.name,
                            managerId: dept.manager_employee_id,
                          })
                        }
                        onDelete={() =>
                          setRemoving({ kind: "department", id: dept.id, name: dept.name })
                        }
                      />
                    )}
                  </div>
                  {canEdit && (
                    <Button
                      variant="secondary"
                      onClick={() => setPositionEdit({ department_id: dept.id })}
                    >
                      <Plus />
                      Pozisyon ekle
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-sm text-foreground-muted">Ekipler</span>
                  {teams.length === 0 && !canEdit && (
                    <span className="text-sm text-foreground-muted">Ekip yok</span>
                  )}
                  {teams.map((t) =>
                    canEdit ? (
                      <DropdownMenu key={t.id}>
                        <DropdownMenuTrigger
                          className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          aria-label={`${t.name} ekibi için işlemler`}
                        >
                          <Badge className="cursor-pointer hover:bg-surface-muted">{t.name}</Badge>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          <DropdownMenuItem
                            onSelect={() => setNaming({ kind: "team", id: t.id, name: t.name })}
                          >
                            <PencilLine />
                            Adını değiştir
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            tone="danger"
                            onSelect={() => setRemoving({ kind: "team", id: t.id, name: t.name })}
                          >
                            <Trash2 />
                            Ekibi sil
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <Badge key={t.id}>{t.name}</Badge>
                    ),
                  )}
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNaming({ kind: "team", parentId: dept.id, name: "" })}
                    >
                      <Plus />
                      Ekip ekle
                    </Button>
                  )}
                </div>

                <DataTable
                  caption={`${dept.name} pozisyonları`}
                  data={positions}
                  loading={!data && !failed}
                  columns={columns}
                  getRowId={(p) => p.id}
                  initialSort={{ id: "name" }}
                  search={SEARCH}
                  empty={{
                    illustration: "people",
                    title: "Bu departmanda pozisyon yok",
                    description:
                      "Pozisyon bir unvandır ve birden çok çalışan atanabilir. Ad verin, bağlı olduğu pozisyonu ve isterseniz kadroyu seçin.",
                    action: canEdit && (
                      <Button
                        variant="secondary"
                        onClick={() => setPositionEdit({ department_id: dept.id })}
                      >
                        <Plus />
                        İlk pozisyonu ekle
                      </Button>
                    ),
                  }}
                />
              </>
            )}
          </section>
        </div>
      )}

      <NameDialog
        edit={naming}
        people={data?.people ?? []}
        tenantId={panel.tenantId}
        onClose={() => setNaming(null)}
        onSaved={(kind, id) => {
          setNaming(null);
          if (kind === "department") setDeptId(id);
          if (kind === "organization") setOrgId(id);
          panel.refresh();
        }}
      />
      <PositionDialog
        edit={positionEdit}
        data={data}
        onClose={() => setPositionEdit(null)}
        onSaved={() => {
          setPositionEdit(null);
          panel.refresh();
        }}
      />
      <CardListsDialog
        open={listsOpen}
        data={data}
        tenantId={panel.tenantId}
        onClose={() => setListsOpen(false)}
        onSaved={panel.refresh}
      />
      {data && canEdit && (
        <OrgImportDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          panel={panel}
          data={data}
        />
      )}
      <RemoveDialog
        target={removing}
        onClose={() => setRemoving(null)}
        onRemoved={() => {
          setRemoving(null);
          panel.refresh();
        }}
      />
    </Page>
  );
}

const SEARCH = { placeholder: "Pozisyon ara", text: (p: Position) => p.name };

function RowMenu({
  label,
  onEdit,
  onDelete,
}: {
  label: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${label} için işlemler`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>
            <PencilLine />
            Düzenle
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" onSelect={onDelete}>
            <Trash2 />
            Sil
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const PARENT_COLUMN = {
  organization: "tenant_id",
  location: "organization_id",
  department: "organization_id",
  team: "department_id",
} as const;

function NameDialog({
  edit,
  people,
  tenantId,
  onClose,
  onSaved,
}: {
  edit: NameEdit | null;
  people: Named[];
  tenantId: string;
  onClose: () => void;
  onSaved: (kind: NameEdit["kind"], id: string) => void;
}) {
  const hasExpense = usePanel().features.has("expense");
  const [name, setName] = useState("");
  const [manager, setManager] = useState("");
  /** Monthly expense budget as typed; undefined until read, and then it is not shown or written. */
  const [budget, setBudget] = useState<string>();
  const [savedBudget, setSavedBudget] = useState("");
  const [budgetError, setBudgetError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(edit?.name ?? "");
    setManager(edit?.managerId ?? "");
    setError(null);
    setBudget(undefined);
    if (edit?.kind !== "department" || !edit.id || !hasExpense) return;
    let live = true;
    supabase
      .from("department_budgets")
      .select("amount")
      .eq("department_id", edit.id)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!live || e) return;
        setSavedBudget(data ? String(data.amount) : "");
        setBudget(data ? String(data.amount) : "");
      });
    return () => {
      live = false;
    };
  }, [edit, hasExpense]);
  if (!edit) return null;
  const noun = NOUN[edit.kind];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const value = name.trim();
    if (!value) return setError(`${noun} adını yazın`);
    if (value.length > 100) return setError("En fazla 100 karakter");
    const amount = Number(budget || 0);
    if (budget && !(amount > 0 && amount < 1e12))
      return setBudgetError("0'dan büyük bir tutar yazın ya da boş bırakın");
    setBusy(true);
    const table = supabase.from(TABLE[edit.kind]);
    const res = edit.id
      ? await table
          .update(
            // The head is only written when the select was shown (people loaded).
            edit.kind === "department" && people.length > 0
              ? { name: value, manager_employee_id: manager || null }
              : { name: value },
          )
          .eq("id", edit.id)
          .select("id")
          .single()
      : await table
          .insert({
            name: value,
            [PARENT_COLUMN[edit.kind]]: edit.kind === "organization" ? tenantId : edit.parentId,
          })
          .select("id")
          .single();
    if (!res.error && budget !== undefined && budget !== savedBudget) {
      const budgets = supabase.from("department_budgets");
      const { error: e } = budget
        ? await budgets.upsert(
            { tenant_id: tenantId, department_id: res.data.id, amount },
            { onConflict: "department_id,tenant_id" },
          )
        : await budgets.delete().eq("department_id", res.data.id);
      if (e) {
        setBusy(false);
        return setBudgetError("Bütçe kaydedilemedi. Tekrar deneyin.");
      }
    }
    setBusy(false);
    if (res.error) return setError(writeError(edit.kind, res.error));
    toast.success(edit.id ? `${noun} kaydedildi` : `${noun} eklendi`, { description: value });
    onSaved(edit.kind, res.data.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : Plus}
        title={
          !edit.id
            ? `${noun} ekle`
            : edit.kind === "department"
              ? "Departmanı düzenle"
              : `${noun} adını değiştir`
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-name-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : edit.id ? "Kaydet" : "Ekle"}
            </Button>
          </>
        }
      >
        <form id="org-name-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={`${noun} adı`} error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                value={name}
                placeholder={PLACEHOLDER[edit.kind]}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
          {edit.kind === "department" && edit.id && people.length > 0 && (
            <Field
              label="Departman müdürü"
              hint="Onay akışlarında “departman müdürü” seçildiğinde talep ona gider."
            >
              {(p) => (
                <Select
                  value={manager || "none"}
                  onValueChange={(v) => setManager(v === "none" ? "" : v)}
                >
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Belirtilmedi</SelectItem>
                    {people.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          {budget !== undefined && (
            <Field
              label="Aylık masraf bütçesi (TL)"
              hint="O ay açılan bekleyen ve onaylanan masraf talepleri bu tutarı aşarsa departman müdürü de onaylar. Boşsa sınır yoktur."
              error={budgetError}
            >
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={budget}
                  onChange={(e) => {
                    setBudget(e.target.value);
                    setBudgetError(undefined);
                  }}
                />
              )}
            </Field>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

const PLACEHOLDER: Record<NameEdit["kind"], string> = {
  organization: "Kaya Tekstil Ankara",
  location: "İstanbul Merkez",
  department: "Satış",
  team: "Kurumsal Satış",
};

function PositionDialog({
  edit,
  data,
  onClose,
  onSaved,
}: {
  edit: Partial<Position> | null;
  data: OrgData | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [teamId, setTeamId] = useState(NONE);
  const [locationId, setLocationId] = useState(NONE);
  const [parentId, setParentId] = useState(NONE);
  const [headcount, setHeadcount] = useState("");
  const [headcountError, setHeadcountError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(edit?.name ?? "");
    setTeamId(edit?.team_id ?? NONE);
    setLocationId(edit?.location_id ?? NONE);
    setParentId(edit?.parent_position_id ?? NONE);
    setHeadcount(edit?.headcount ? String(edit.headcount) : "");
    setHeadcountError(null);
    setError(null);
    setAlert(null);
  }, [edit]);
  if (!edit || !data) return null;

  const dept = data.departments.find((d) => d.id === edit.department_id);
  const teams = data.teams.filter((t) => t.department_id === edit.department_id);
  const locations = data.locations.filter((l) => l.organization_id === dept?.organization_id);
  const deptName = (id: string) => data.departments.find((d) => d.id === id)?.name ?? "";
  const parents = data.positions.filter((p) => p.id !== edit.id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const value = name.trim();
    if (!value) return setError("Pozisyon adını yazın");
    if (value.length > 100) return setError("En fazla 100 karakter");
    const count = headcount.trim() === "" ? null : Number(headcount);
    if (count !== null && !(Number.isInteger(count) && count >= 1 && count <= 10000))
      return setHeadcountError("1 ile 10.000 arasında bir tam sayı yazın veya boş bırakın");
    setBusy(true);
    const fields = {
      headcount: count,
      name: value,
      team_id: teamId === NONE ? null : teamId,
      location_id: locationId === NONE ? null : locationId,
      parent_position_id: parentId === NONE ? null : parentId,
    };
    const { error: err } = edit.id
      ? await supabase.from("positions").update(fields).eq("id", edit.id)
      : await supabase.from("positions").insert({ ...fields, department_id: edit.department_id });
    setBusy(false);
    if (err) return setAlert(writeError("position", err));
    toast.success(edit.id ? "Pozisyon kaydedildi" : "Pozisyon eklendi", { description: value });
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : Plus}
        title={edit.id ? "Pozisyonu düzenle" : "Pozisyon ekle"}
        description={dept?.name}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-position-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : edit.id ? "Kaydet" : "Ekle"}
            </Button>
          </>
        }
      >
        <form id="org-position-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Pozisyon adı"
            hint="Kişinin değil görevin adı. Örnek: Saha Satış Uzmanı"
            error={error ?? undefined}
          >
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
          <Field
            label="Bağlı olduğu pozisyon"
            hint="Bu pozisyondaki kişinin yöneticisi buradan belirlenir."
          >
            {(p) => (
              <Select value={parentId} onValueChange={setParentId}>
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>En üst pozisyon (yöneticisi yok)</SelectItem>
                  {parents.map((x) => (
                    <SelectItem key={x.id} value={x.id}>
                      {x.name} · {deptName(x.department_id)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field
            label="Kadro"
            hint="Bu pozisyonda planlanan çalışan sayısı. Boş bırakırsanız sınırsız olur."
            error={headcountError ?? undefined}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                placeholder="Sınırsız"
                className="max-w-40"
                value={headcount}
                onChange={(e) => {
                  setHeadcount(e.target.value.replace(/\D/g, ""));
                  setHeadcountError(null);
                }}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Ekip">
              {(p) => (
                <Select value={teamId} onValueChange={setTeamId}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Ekip yok</SelectItem>
                    {teams.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Lokasyon">
              {(p) => (
                <Select value={locationId} onValueChange={setLocationId}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Belirtilmedi</SelectItem>
                    {locations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({
  target,
  onClose,
  onRemoved,
}: {
  target: Removal | null;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  useEffect(() => setAlert(null), [target]);
  if (!target) return null;
  const noun = NOUN[target.kind];

  async function remove() {
    if (!target) return;
    setBusy(true);
    const { error } = await supabase.from(TABLE[target.kind]).delete().eq("id", target.id);
    setBusy(false);
    if (error) return setAlert(writeError(target.kind, error));
    toast.success(`“${target.name}” silindi`);
    onRemoved();
  }

  return (
    <ConfirmDialog
      icon={<Trash2 />}
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${noun} silinsin mi?`}
      description={`“${target.name}”`}
      points={
        target.kind === "position"
          ? [
              "Pozisyon şemadan silinir.",
              "Ona bağlı pozisyonlar en üst pozisyon olur; yöneticilerini yeniden seçmeniz gerekir.",
              "Bu işlem geri alınamaz.",
            ]
          : [`${noun} silinir.`, "Bu işlem geri alınamaz."]
      }
      confirmLabel={DELETE_LABEL[target.kind]}
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-3">{alert}</Alert>}
    </ConfirmDialog>
  );
}
