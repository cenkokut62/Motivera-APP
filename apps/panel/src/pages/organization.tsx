import {
  Alert,
  Avatar,
  Badge,
  Block,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Figure,
  Figures,
  IconTile,
  Input,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "@motivera/ui";
import {
  Ellipsis,
  Flag,
  Layers,
  List,
  MapPin,
  PencilLine,
  Plus,
  Route,
  Search,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  UsersRound,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { CardListsDialog } from "./card-lists";
import { staffing } from "./org-chart/layout";
import { OrgChart } from "./org-chart/org-chart";
import {
  DepartmentsDialog,
  type NameEdit,
  NameDialog,
  PositionDialog,
  type Removal,
  RemoveDialog,
} from "./org-dialogs";
import { type OrgIssue, managerLabel, orgFigures, orgIssues } from "./org-health";
import { OrgImportDialog } from "./org-import-dialog";

export interface Named {
  id: string;
  name: string;
}
export interface OrgPerson extends Named {
  position_id: string;
}
export interface OrgData {
  organizations: Named[];
  locations: (Named & { organization_id: string })[];
  departments: (Named & { organization_id: string; manager_employee_id?: string | null })[];
  /** Active staff with the position they hold; empty when the viewer lacks employees.view. */
  people: OrgPerson[];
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
  const people: OrgPerson[] = [];
  if (withStaff) {
    // The API returns at most 1000 rows a call.
    for (let from = 0; ; from += 1000) {
      const staff = await supabase
        .from("employees")
        .select("id, first_name, last_name, position_id")
        .eq("tenant_id", tenantId)
        .neq("status", "left")
        .order("first_name")
        .order("id")
        .range(from, from + 999);
      if (staff.error) throw staff.error;
      for (const e of staff.data)
        people.push({
          id: e.id,
          name: `${e.first_name} ${e.last_name}`,
          position_id: e.position_id,
        });
      if (staff.data.length < 1000) break;
    }
    filled = {};
    for (const p of people) filled[p.position_id] = (filled[p.position_id] ?? 0) + 1;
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
  const [naming, setNaming] = useState<NameEdit | null>(null);
  const [positionEdit, setPositionEdit] = useState<Partial<Position> | null>(null);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [addingDepartments, setAddingDepartments] = useState(false);
  const [listsOpen, setListsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const orgs = data?.organizations ?? [];
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];
  const departments = data?.departments.filter((d) => d.organization_id === org?.id) ?? [];
  const locations = data?.locations.filter((l) => l.organization_id === org?.id) ?? [];
  const figures = useMemo(() => data && org && orgFigures(data, org.id), [data, org]);
  const issues = useMemo(
    () => (data && org && canEdit ? orgIssues(data, org.id) : []),
    [data, org, canEdit],
  );

  const editDepartment = (id: string) => {
    const d = departments.find((x) => x.id === id);
    if (d) setNaming({ kind: "department", id, name: d.name, managerId: d.manager_employee_id });
  };
  const fix = (issue: OrgIssue) => {
    if (issue.kind === "head") editDepartment(issue.id);
    else if (issue.kind === "empty") setPositionEdit({ department_id: issue.id });
    else setPositionEdit(data?.positions.find((p) => p.id === issue.id) ?? null);
  };

  return (
    <Page
      width="wide"
      title="Organizasyon yapısı"
      description="Kim hangi görevde, kime bağlı? Onaylar ve izinler bu yapıya göre doğru kişiye gider."
      actions={
        canEdit &&
        org && (
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">Diğer</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                  <Upload />
                  Excel'den aktar
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setListsOpen(true)}>
                  <List />
                  Maaş bandı ve masraf merkezleri
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setNaming({ kind: "organization", name: "" })}>
                  <Plus />
                  İkinci bir şirket ekle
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
                      <Trash2 />“{org.name}” şirketini sil
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {departments.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button>
                    <Plus />
                    Ekle
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setPositionEdit({})}>
                    <UserRound />
                    Pozisyon
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setAddingDepartments(true)}>
                    <Layers />
                    Departman
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setNaming({ kind: "location", parentId: org.id, name: "" })}
                  >
                    <MapPin />
                    Lokasyon
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )
      }
    >
      {failed && (
        <Alert title="Organizasyon yapısı yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      {!data && !failed && <OverviewSkeleton />}

      {/* One company is the default: the layer stays out of sight until a second one exists. */}
      {orgs.length > 1 && (
        <Tabs value={org?.id} onValueChange={setOrgId}>
          <TabsList aria-label="Şirket" className="w-fit max-w-full">
            {orgs.map((o) => (
              <TabsTrigger key={o.id} value={o.id}>
                {o.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {data && departments.length === 0 && (
        // Signup builds no structure (2026-12-16): one dialog opens the company and its departments.
        <div className="framed py-6">
          <EmptyState
            illustration="people"
            title="Yapınızı birkaç dakikada kurun"
            description="Departmanlarınızı seçin, görevleri ekleyin. Şema kendiliğinden çizilir."
            action={
              canEdit && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => setAddingDepartments(true)}>
                    <Layers />
                    Departmanları seç
                  </Button>
                  <Button variant="secondary" onClick={() => setImportOpen(true)}>
                    <Upload />
                    Excel'den aktar
                  </Button>
                </div>
              )
            }
          />
        </div>
      )}

      {data && org && figures && departments.length > 0 && (
        <>
          <Figures>
            <Figure
              icon={Layers}
              label="Departman"
              value={figures.departments}
              note={figures.teams ? `${figures.teams} ekip` : "Ekip tanımlanmadı"}
            />
            <Figure
              icon={UserRound}
              label="Pozisyon"
              value={figures.positions}
              note="Şirketteki farklı görevler"
            />
            {data.filled && (
              <Figure
                icon={UsersRound}
                label="Çalışan"
                value={figures.people}
                note="Bir görevde çalışan kişiler"
              />
            )}
            {data.filled && (
              <Figure
                icon={Flag}
                label="Açık kadro"
                value={figures.open}
                note={figures.open ? "Doldurulmayı bekleyen yer" : "Planlanan yerler dolu"}
              />
            )}
          </Figures>

          {issues.length > 0 && <Issues issues={issues} onFix={fix} />}

          <Tabs defaultValue="chart">
            <TabsList className="w-fit max-w-full">
              <TabsTrigger value="chart" icon={<Route />}>
                Şema
              </TabsTrigger>
              <TabsTrigger value="departments" icon={<Layers />}>
                Departmanlar
              </TabsTrigger>
              <TabsTrigger value="locations" icon={<MapPin />}>
                Lokasyonlar
              </TabsTrigger>
            </TabsList>
            <TabsContent value="chart">
              <OrgChart
                data={data}
                organizationId={org.id}
                canEdit={canEdit}
                onAddPosition={(id) => setPositionEdit({ department_id: id })}
                onEditPosition={setPositionEdit}
                onRemovePosition={(p) => setRemoving({ kind: "position", id: p.id, name: p.name })}
                onSaved={panel.refresh}
              />
            </TabsContent>
            <TabsContent value="departments">
              <Departments
                data={data}
                departments={departments}
                canEdit={canEdit}
                onEditDepartment={editDepartment}
                onName={setNaming}
                onPosition={setPositionEdit}
                onRemove={setRemoving}
              />
            </TabsContent>
            <TabsContent value="locations">
              <Locations
                data={data}
                locations={locations}
                canEdit={canEdit}
                onAdd={() => setNaming({ kind: "location", parentId: org.id, name: "" })}
                onName={setNaming}
                onRemove={setRemoving}
              />
            </TabsContent>
          </Tabs>
        </>
      )}

      <NameDialog
        edit={naming}
        people={data?.people ?? []}
        tenantId={panel.tenantId}
        onClose={() => setNaming(null)}
        onSaved={(kind, id) => {
          setNaming(null);
          if (kind === "organization") setOrgId(id);
          panel.refresh();
        }}
      />
      <DepartmentsDialog
        open={addingDepartments}
        organization={org}
        existing={departments.map((d) => d.name)}
        tenantId={panel.tenantId}
        tenantName={panel.tenantName}
        onClose={() => setAddingDepartments(false)}
        onSaved={() => {
          setAddingDepartments(false);
          panel.refresh();
        }}
      />
      <PositionDialog
        edit={positionEdit}
        data={data}
        organizationId={org?.id}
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

const FIX: Record<OrgIssue["kind"], string> = {
  manager: "Yöneticisini seç",
  head: "Müdür seç",
  empty: "Pozisyon ekle",
  over: "Sayıyı düzelt",
};
/** One line until opened, so the chart stays in sight. */
function Issues({ issues, onFix }: { issues: OrgIssue[]; onFix: (i: OrgIssue) => void }) {
  const [open, setOpen] = useState(false);
  const title = `Yapınızda ${issues.length} eksik var`;
  const note = "Tamamlanmazsa bazı talepler doğru kişiye ulaşmayabilir.";
  if (!open)
    return (
      <Rows framed>
        <Row lead={<IconTile icon={TriangleAlert} tone="warning" />} title={title} detail={note}>
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            Tek tek tamamla
          </Button>
        </Row>
      </Rows>
    );
  return (
    <Block
      title={title}
      icon={TriangleAlert}
      note={note}
      action={
        <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
          Kapat
        </Button>
      }
    >
      <Rows className="max-h-96 overflow-y-auto">
        {issues.map((i) => (
          <Row
            key={`${i.kind}-${i.id}`}
            lead={<IconTile icon={ISSUE_ICON[i.kind]} />}
            title={i.title}
            detail={i.detail}
          >
            <Button variant="secondary" size="sm" onClick={() => onFix(i)}>
              {FIX[i.kind]}
            </Button>
          </Row>
        ))}
      </Rows>
    </Block>
  );
}
const ISSUE_ICON = { manager: Route, head: UserRound, empty: Layers, over: UsersRound } as const;

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

/** Every department as a card with its positions; one search looks through all of them. */
function Departments({
  data,
  departments,
  canEdit,
  onEditDepartment,
  onName,
  onPosition,
  onRemove,
}: {
  data: OrgData;
  departments: OrgData["departments"];
  canEdit: boolean;
  onEditDepartment: (id: string) => void;
  onName: (e: NameEdit) => void;
  onPosition: (p: Partial<Position>) => void;
  onRemove: (r: Removal) => void;
}) {
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const people = useMemo(() => {
    const map = new Map<string, OrgPerson[]>();
    for (const p of data.people) map.set(p.position_id, [...(map.get(p.position_id) ?? []), p]);
    return map;
  }, [data]);
  const shown = departments
    .map((d) => ({
      d,
      positions: data.positions.filter(
        (p) =>
          p.department_id === d.id &&
          (!q ||
            fold(d.name).includes(q) ||
            fold(p.name).includes(q) ||
            people.get(p.id)?.some((x) => fold(x.name).includes(q))),
      ),
    }))
    .filter(({ d, positions }) => !q || positions.length > 0 || fold(d.name).includes(q));

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-sm">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
        />
        <Input
          type="search"
          aria-label="Kişi, görev veya departman ara"
          placeholder="Kişi, görev veya departman ara"
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {shown.length === 0 && (
        <div className="framed py-6">
          <EmptyState
            illustration="search"
            title="Sonuç yok"
            description="Yazımı kontrol edin ya da daha kısa bir arama deneyin."
          />
        </div>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {shown.map(({ d, positions }) => {
          const head = data.people.find((p) => p.id === d.manager_employee_id);
          const teams = data.teams.filter((t) => t.department_id === d.id);
          const groups = [
            { team: undefined, list: positions.filter((p) => !p.team_id) },
            ...teams.map((t) => ({ team: t, list: positions.filter((p) => p.team_id === t.id) })),
          ].filter((g) => g.list.length > 0 || (g.team && !q));
          return (
            <Block
              key={d.id}
              title={d.name}
              icon={Layers}
              note={
                head ? `Müdürü ${head.name}` : data.filled ? "Müdürü henüz seçilmedi" : undefined
              }
              action={
                canEdit && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onPosition({ department_id: d.id })}
                    >
                      <Plus />
                      Pozisyon
                    </Button>
                    <RowMenu
                      label={d.name}
                      onEdit={() => onEditDepartment(d.id)}
                      onDelete={() => onRemove({ kind: "department", id: d.id, name: d.name })}
                    >
                      <DropdownMenuItem
                        onSelect={() => onName({ kind: "team", parentId: d.id, name: "" })}
                      >
                        <UsersRound />
                        Ekip ekle
                      </DropdownMenuItem>
                    </RowMenu>
                  </>
                )
              }
            >
              {groups.length === 0 && (
                <p className="px-2.5 py-3 text-sm text-foreground-muted">Henüz pozisyon yok.</p>
              )}
              {groups.map(({ team, list }) => (
                <div key={team?.id ?? "none"}>
                  {team && (
                    <div className="flex items-center justify-between gap-2 px-2.5 pt-3 pb-1">
                      <h3 className="text-[0.8125rem] font-medium text-foreground-muted">
                        {team.name} ekibi
                      </h3>
                      {canEdit && (
                        <RowMenu
                          label={`${team.name} ekibi`}
                          onEdit={() => onName({ kind: "team", id: team.id, name: team.name })}
                          onDelete={() => onRemove({ kind: "team", id: team.id, name: team.name })}
                        />
                      )}
                    </div>
                  )}
                  {list.length === 0 ? (
                    <p className="px-2.5 pb-3 text-sm text-foreground-muted">
                      Bu ekipte pozisyon yok.
                    </p>
                  ) : (
                    <Rows>
                      {list.map((p) => (
                        <PositionRow
                          key={p.id}
                          data={data}
                          position={p}
                          people={people.get(p.id) ?? []}
                          menu={
                            canEdit && (
                              <RowMenu
                                label={p.name}
                                onEdit={() => onPosition(p)}
                                onDelete={() =>
                                  onRemove({ kind: "position", id: p.id, name: p.name })
                                }
                              />
                            )
                          }
                        />
                      ))}
                    </Rows>
                  )}
                </div>
              ))}
            </Block>
          );
        })}
      </div>
    </div>
  );
}

function PositionRow({
  data,
  position: p,
  people,
  menu,
}: {
  data: OrgData;
  position: Position;
  people: OrgPerson[];
  menu: ReactNode;
}) {
  const manager = data.positions.find((x) => x.id === p.parent_position_id);
  const location = data.locations.find((l) => l.id === p.location_id);
  const staff = staffing(p.headcount, data.filled ? (data.filled[p.id] ?? 0) : null);
  return (
    <Row
      lead={<IconTile icon={UserRound} />}
      title={p.name}
      detail={
        <>
          {manager ? `${managerLabel(data, manager)} yönetiminde` : "En üstte, kimseye bağlı değil"}
          {location && `, ${location.name}`}
        </>
      }
    >
      <People people={people} />
      {staff.text && <Badge tone={staff.over ? "warning" : "neutral"}>{staff.text}</Badge>}
      {menu}
    </Row>
  );
}

/** Up to three faces, then a count; the names are read out in full. */
function People({ people }: { people: OrgPerson[] }) {
  if (!people.length) return null;
  const names = people.slice(0, 10).map((p) => p.name);
  const text = names.join(", ") + (people.length > 10 ? ` ve ${people.length - 10} kişi daha` : "");
  return (
    <span className="flex items-center" title={text}>
      <span className="sr-only">{text}</span>
      {people.slice(0, 3).map((p, i) => (
        <span key={p.id} aria-hidden className={cn("flex", i > 0 && "-ml-2")}>
          <Avatar name={p.name} id={p.id} size={26} />
        </span>
      ))}
      {people.length > 3 && (
        <span aria-hidden className="ml-1 text-xs text-foreground-muted tabular-nums">
          +{people.length - 3}
        </span>
      )}
    </span>
  );
}

function Locations({
  data,
  locations,
  canEdit,
  onAdd,
  onName,
  onRemove,
}: {
  data: OrgData;
  locations: OrgData["locations"];
  canEdit: boolean;
  onAdd: () => void;
  onName: (e: NameEdit) => void;
  onRemove: (r: Removal) => void;
}) {
  return (
    <Block
      title="Lokasyonlar"
      icon={MapPin}
      note="Şube, ofis, mağaza ya da fabrika. Pozisyona seçince kişinin nerede çalıştığı belli olur."
      action={
        canEdit && (
          <Button variant="secondary" size="sm" onClick={onAdd}>
            <Plus />
            Lokasyon
          </Button>
        )
      }
    >
      {locations.length === 0 ? (
        <p className="px-2.5 py-3 text-sm text-foreground-muted">
          Henüz lokasyon yok. Tek yerde çalışıyorsanız eklemeniz gerekmez.
        </p>
      ) : (
        <Rows>
          {locations.map((l) => {
            const here = data.positions.filter((p) => p.location_id === l.id);
            return (
              <Row
                key={l.id}
                lead={<IconTile icon={MapPin} />}
                title={l.name}
                detail={here.length ? `${here.length} pozisyon` : "Henüz pozisyon seçilmedi"}
              >
                {canEdit && (
                  <RowMenu
                    label={l.name}
                    onEdit={() => onName({ kind: "location", id: l.id, name: l.name })}
                    onDelete={() => onRemove({ kind: "location", id: l.id, name: l.name })}
                  />
                )}
              </Row>
            );
          })}
        </Rows>
      )}
    </Block>
  );
}

function RowMenu({
  label,
  onEdit,
  onDelete,
  children,
}: {
  label: string;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`${label} için işlemler`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {children}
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
  );
}
