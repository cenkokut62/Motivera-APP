import {
  Alert,
  Block,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IconTile,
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
  Check,
  ChevronDown,
  Layers,
  List,
  MapPin,
  PencilLine,
  Plus,
  Route,
  Trash2,
  Upload,
  UserRound,
} from "@motivera/ui/icons";
import { Building2 } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { CardListsDialog } from "./card-lists";
import { OrgBuilder } from "./org-builder";
import { DepartmentTree } from "./org-chart/department-tree";
import { OrgChart } from "./org-chart/org-chart";
import {
  DepartmentsDialog,
  type NameEdit,
  NameDialog,
  PositionDialog,
  type Removal,
  RemoveDialog,
} from "./org-dialogs";
import { OrgGaps } from "./org-gaps";
import { OrgImportDialog } from "./org-import-dialog";
import { OrgPanel, RowMenu, type Selected } from "./org-panel";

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
  departments: (Named & {
    organization_id: string;
    /** The department it sits under; none: directly under the organization. */
    parent_department_id?: string | null;
    manager_employee_id?: string | null;
  })[];
  /** Active staff with the position they hold; empty when the viewer lacks employees.view. */
  people: OrgPerson[];
  teams: (Named & { department_id: string })[];
  positions: Position[];
  /** Tenant lists the card picks from (PR 2.2b-1). */
  salaryBands: Named[];
  costCenters: Named[];
  workCalendars: Named[];
  /** Added to the hire date as the probation end: ISO 8601 "P2M" or "P45D"; none: not filled in. */
  probationPeriod?: string | null;
  /** The tenant's own card fields (PR 2.2b-2), in display order. */
  customFields: CustomField[];
  /** File fields hold no value on the card: they are filled in the documents section. */
  fileFields?: CustomField[];
  /** People holding each position (not left); null when the viewer lacks employees.view. */
  filled: Record<string, number> | null;
}
export interface CustomField {
  id: string;
  label: string;
  kind: "text" | "number" | "date" | "select" | "multi" | "boolean" | "person" | "file";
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
    q("departments", "id, name, organization_id, parent_department_id, manager_employee_id"),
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
    supabase.from("tenants").select("probation_period").eq("id", tenantId),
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
    tenant,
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
    customFields: (customFields as unknown as CustomField[]).filter((x) => x.kind !== "file"),
    fileFields: (customFields as unknown as CustomField[]).filter((x) => x.kind === "file"),
    probationPeriod: (tenant as { probation_period: string | null }[])[0]?.probation_period,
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
  const [selected, setSelected] = useState<Selected>(null);
  const [tab, setTab] = useState("build");
  const [addingPosition, setAddingPosition] = useState<{ departmentId: string } | null>(null);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [addingDepartments, setAddingDepartments] = useState<{ parentId: string } | null>(null);
  const [listsOpen, setListsOpen] = useState(false);
  // The side panel takes room only when it has something to say.
  const [gaps, setGaps] = useState(false);
  const side = useRef<HTMLDivElement>(null);
  // On a narrow screen the panel is below the whole list: bring it into sight.
  useEffect(() => {
    if ((selected || gaps) && !window.matchMedia("(min-width: 1024px)").matches)
      side.current?.scrollIntoView({ block: "start" });
  }, [selected, gaps]);
  const [importOpen, setImportOpen] = useState(false);

  const orgs = data?.organizations ?? [];
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];
  const departments = data?.departments.filter((d) => d.organization_id === org?.id) ?? [];
  const locations = data?.locations.filter((l) => l.organization_id === org?.id) ?? [];
  const chosenPosition =
    selected?.kind === "position" ? data?.positions.find((p) => p.id === selected.id) : undefined;
  /** What is chosen decides where a new record goes. */
  const here =
    selected?.kind === "department" ? selected.id : (chosenPosition?.department_id ?? "");
  const openCompany = (id: string) => {
    setOrgId(id);
    setSelected(null);
  };
  return (
    <Page
      width="wide"
      title="Organizasyon yapısı"
      description="Hangi departman neyin altında, kim hangi görevde, kime bağlı? Onaylar buradaki yöneticilere gider."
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
                <DropdownMenuContent align="end" className="w-80">
                  {(
                    [
                      [
                        Layers,
                        "Departman",
                        "Şirketin ya da başka bir departmanın altına",
                        () => setAddingDepartments({ parentId: here }),
                      ],
                      [
                        UserRound,
                        "Pozisyon",
                        "Departmandaki bir görev ve kime bağlı olduğu",
                        () => setAddingPosition({ departmentId: here }),
                      ],
                      [
                        MapPin,
                        "Lokasyon",
                        "Şube, ofis, mağaza ya da fabrika",
                        () => setNaming({ kind: "location", parentId: org.id, name: "" }),
                      ],
                    ] as const
                  ).map(([icon, name, hint, run]) => (
                    <DropdownMenuItem
                      key={name}
                      className="h-auto items-center gap-3 py-2"
                      onSelect={run}
                    >
                      <IconTile icon={icon} />
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium">{name}</span>
                        <span className="text-[0.8125rem] text-foreground-muted">{hint}</span>
                      </span>
                    </DropdownMenuItem>
                  ))}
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

      {org && departments.length === 0 && (
        <div>
          <CompanyMenu
            companies={orgs}
            company={org}
            canEdit={canEdit}
            onOpen={openCompany}
            onName={setNaming}
            onRemove={setRemoving}
          />
        </div>
      )}

      {data && departments.length === 0 && (
        // Signup builds no structure (2026-12-16): one dialog opens the company and its departments.
        <div className="framed py-6">
          <EmptyState
            illustration="people"
            title={
              orgs.length > 1
                ? `${org?.name} için departman ekleyin`
                : "Yapınızı birkaç dakikada kurun"
            }
            description="Departmanlarınızı seçin, görevleri ekleyin. Şema kendiliğinden çizilir."
            action={
              canEdit && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => setAddingDepartments({ parentId: "" })}>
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

      {data && org && departments.length > 0 && (
        <Tabs value={tab} onValueChange={setTab}>
          <div className="flex flex-wrap items-center gap-3">
            <CompanyMenu
              companies={orgs}
              company={org}
              canEdit={canEdit}
              onOpen={openCompany}
              onName={setNaming}
              onRemove={setRemoving}
            />
            <TabsList className="w-fit max-w-full">
              <TabsTrigger value="build" icon={<PencilLine />}>
                Kur
              </TabsTrigger>
              <TabsTrigger value="departments" icon={<Layers />}>
                Şema
              </TabsTrigger>
              <TabsTrigger value="positions" icon={<Route />}>
                Kim kime bağlı
              </TabsTrigger>
              <TabsTrigger value="locations" icon={<MapPin />}>
                Lokasyonlar
              </TabsTrigger>
            </TabsList>
            {canEdit && (
              <div className="ml-auto">
                <OrgGaps
                  data={data}
                  organizationId={org.id}
                  onOpen={() => {
                    setSelected(null);
                    setGaps((open) => !open || selected !== null);
                  }}
                />
              </div>
            )}
          </div>
          {/* Another company is another chart: nothing of the first one stays. */}
          <div
            key={org.id}
            className={cn(
              "mt-4 grid gap-4",
              (selected || gaps) && "lg:grid-cols-[minmax(0,1fr)_24rem]",
            )}
          >
            <div className="min-w-0">
              <TabsContent value="build" className="mt-0">
                <OrgBuilder
                  data={data}
                  company={org}
                  canEdit={canEdit}
                  onSelect={setSelected}
                  onSaved={panel.refresh}
                  onName={setNaming}
                  onRemove={setRemoving}
                />
              </TabsContent>
              <TabsContent value="departments" className="mt-0">
                <DepartmentTree
                  data={data}
                  organizationId={org.id}
                  canEdit={canEdit}
                  selected={here || null}
                  onSelect={(id) => setSelected(id ? { kind: "department", id } : null)}
                  onSaved={panel.refresh}
                />
              </TabsContent>
              <TabsContent value="positions" className="mt-0">
                <OrgChart
                  data={data}
                  organizationId={org.id}
                  canEdit={canEdit}
                  selected={
                    selected && (selected.kind === "department" ? `d:${selected.id}` : selected.id)
                  }
                  onSelect={(id) =>
                    setSelected(
                      id
                        ? id.startsWith("d:")
                          ? { kind: "department", id: id.slice(2) }
                          : { kind: "position", id }
                        : null,
                    )
                  }
                  onAddPosition={(departmentId) => setAddingPosition({ departmentId })}
                  onSaved={panel.refresh}
                />
              </TabsContent>
              <TabsContent value="locations" className="mt-0">
                <Locations
                  data={data}
                  locations={locations}
                  canEdit={canEdit}
                  onAdd={() => setNaming({ kind: "location", parentId: org.id, name: "" })}
                  onName={setNaming}
                  onRemove={setRemoving}
                />
              </TabsContent>
            </div>
            {(selected || gaps) && (
              <div
                ref={side}
                className="flex min-w-0 scroll-mt-20 flex-col gap-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto"
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-end"
                  onClick={() => {
                    setSelected(null);
                    setGaps(false);
                  }}
                >
                  Kapat
                </Button>
                <OrgPanel
                  data={data}
                  company={org}
                  canEdit={canEdit}
                  selected={selected}
                  onSelect={setSelected}
                  onSaved={panel.refresh}
                  onAddDepartment={(parentId) => setAddingDepartments({ parentId })}
                  onAddPosition={(departmentId) => setAddingPosition({ departmentId })}
                  onName={setNaming}
                  onRemove={setRemoving}
                />
              </div>
            )}
          </div>
        </Tabs>
      )}

      <NameDialog
        edit={naming}
        company={org?.name}
        tenantId={panel.tenantId}
        onClose={() => setNaming(null)}
        onSaved={(kind, id) => {
          setNaming(null);
          if (kind === "organization") openCompany(id);
          panel.refresh();
        }}
      />
      <DepartmentsDialog
        adding={addingDepartments}
        organization={org}
        existing={departments}
        tenantId={panel.tenantId}
        tenantName={panel.tenantName}
        onClose={() => setAddingDepartments(null)}
        onSaved={(ids) => {
          setAddingDepartments(null);
          if (ids.length === 1) setSelected({ kind: "department", id: ids[0]! });
          panel.refresh();
        }}
      />
      <PositionDialog
        adding={addingPosition}
        data={data}
        company={org}
        onClose={() => setAddingPosition(null)}
        onSaved={(id) => {
          setAddingPosition(null);
          setSelected({ kind: "position", id });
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
        company={org?.name}
        onClose={() => setRemoving(null)}
        onRemoved={() => {
          if (removing?.id === selected?.id || removing?.kind === "organization") setSelected(null);
          setRemoving(null);
          panel.refresh();
        }}
      />
    </Page>
  );
}

/** Which company is on the screen, always in words; the others and its own name are behind it. */
function CompanyMenu({
  companies,
  company,
  canEdit,
  onOpen,
  onName,
  onRemove,
}: {
  companies: Named[];
  company: Named;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onName: (e: NameEdit) => void;
  onRemove: (r: Removal) => void;
}) {
  const label = (
    <>
      <Building2 aria-hidden className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-col text-left leading-tight">
        <span className="text-xs text-foreground-muted">Şirket</span>
        <span className="truncate text-sm font-semibold">{company.name}</span>
      </span>
    </>
  );
  const box =
    "flex h-11 max-w-72 items-center gap-2.5 rounded-control border border-border bg-surface px-3";
  if (!canEdit && companies.length < 2) return <div className={box}>{label}</div>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            box,
            "hover:border-border-strong/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          )}
        >
          {label}
          <ChevronDown aria-hidden className="size-4 shrink-0 text-foreground-muted" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {companies.length > 1 &&
          companies.map((o) => (
            <DropdownMenuItem
              key={o.id}
              aria-current={o.id === company.id || undefined}
              onSelect={() => onOpen(o.id)}
            >
              <Building2 />
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.id === company.id && <Check />}
            </DropdownMenuItem>
          ))}
        {companies.length > 1 && canEdit && <DropdownMenuSeparator />}
        {canEdit && (
          <>
            <DropdownMenuItem
              onSelect={() => onName({ kind: "organization", id: company.id, name: company.name })}
            >
              <PencilLine />
              Adını değiştir
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onName({ kind: "organization", name: "" })}>
              <Plus />
              Başka bir şirket ekle
            </DropdownMenuItem>
            {companies.length > 1 && (
              <DropdownMenuItem
                tone="danger"
                onSelect={() =>
                  onRemove({ kind: "organization", id: company.id, name: company.name })
                }
              >
                <Trash2 />
                Bu şirketi sil
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
