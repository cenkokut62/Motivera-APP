import "@xyflow/react/dist/base.css";
import {
  Avatar,
  Button,
  IconTile,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import {
  Background,
  BackgroundVariant,
  type Connection,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Panel,
  Position as Side,
  ReactFlow,
  type ReactFlowInstance,
  useReactFlow,
} from "@xyflow/react";
import {
  MapPin,
  Maximize,
  Minus,
  PencilLine,
  Plus,
  Trash2,
  UserRound,
  X,
} from "@motivera/ui/icons";
import { createContext, useContext, useMemo, useState } from "react";
import { useRemScale } from "../../lib/rem-scale";
import { supabase } from "../../lib/supabase";
import { holders, managerLabel } from "../org-health";
import type { OrgData } from "../organization";
import { layoutOrg, locationCode, staffing } from "./layout";

type Position = OrgData["positions"][number];

interface ChartContext {
  data: OrgData;
  canEdit: boolean;
  /** Location filter: cards elsewhere fade, the hierarchy stays in place. */
  locationId: string | null;
  onAddPosition: (departmentId: string) => void;
}
const Ctx = createContext<ChartContext | null>(null);
const useChart = () => useContext(Ctx)!;

type ChartNode = Node<{ ref: string }>;

const ALL = "all";
// Text stays readable on first load; a wide chart is panned rather than shrunk.
const FIT = {
  padding: { top: "72px", x: "24px", bottom: "24px" },
  minZoom: 0.7,
  maxZoom: 1,
} as const;

/** Fits the chart and starts it under the toolbar, so the top manager is never cut off. */
async function showTop(flow: ReactFlowInstance<ChartNode, Edge>) {
  await flow.fitView(FIT);
  await flow.setViewport({ ...flow.getViewport(), y: 72 });
}

export function OrgChart({
  data,
  organizationId,
  canEdit,
  onAddPosition,
  onEditPosition,
  onRemovePosition,
  onSaved,
}: {
  data: OrgData;
  organizationId: string;
  canEdit: boolean;
  onAddPosition: (departmentId: string) => void;
  onEditPosition: (position: Position) => void;
  onRemovePosition: (position: Position) => void;
  onSaved: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const locations = data.locations.filter((l) => l.organization_id === organizationId);
  const byId = useMemo(() => new Map(data.positions.map((p) => [p.id, p])), [data]);
  const selected = selectedId ? byId.get(selectedId) : undefined;

  const rem = useRemScale();
  const { nodes, edges } = useMemo(() => {
    const laid = layoutOrg(data, organizationId);
    return {
      nodes: laid.nodes.map((n): ChartNode => ({
        id: n.id,
        type: n.type,
        parentId: n.parentId,
        position: { x: n.position.x * rem, y: n.position.y * rem },
        width: n.width * rem,
        height: n.height * rem,
        data: { ref: n.ref },
        selectable: n.type === "position",
        connectable: canEdit && n.type === "position",
        draggable: false,
        selected: n.id === selectedId,
        ariaLabel: n.type === "position" ? `${byId.get(n.ref)?.name ?? ""} pozisyonu` : undefined,
      })),
      edges: laid.edges.map((e): Edge => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.rail ? "rail-out" : "out",
        targetHandle: e.rail ? "rail-in" : "in",
        type: "smoothstep",
        deletable: canEdit,
        className: cn(
          "org-edge",
          (e.source === selectedId || e.target === selectedId) && "org-edge-active",
        ),
        ariaLabel: `${byId.get(e.target)?.name} → ${byId.get(e.source)?.name}`,
      })),
    };
  }, [data, organizationId, canEdit, selectedId, byId, rem]);

  /** True when `ancestorId` is up the reporting chain of `id` (or is `id`). */
  const reportsTo = (id: string, ancestorId: string) => {
    const seen = new Set<string>();
    for (let p = byId.get(id); p && !seen.has(p.id); p = byId.get(p.parent_position_id ?? "")) {
      if (p.id === ancestorId) return true;
      seen.add(p.id);
    }
    return false;
  };

  async function setManager(positionId: string, managerId: string | null) {
    const position = byId.get(positionId);
    if (!position) return;
    const { error } = await supabase
      .from("positions")
      .update({ parent_position_id: managerId })
      .eq("id", positionId);
    if (error) {
      toast.error("Bağlantı kaydedilemedi", {
        description: error.code === "P0001" ? error.message : "Biraz sonra tekrar deneyin.",
      });
      return;
    }
    toast.success(managerId ? "Yönetici değişti" : "Bağlantı kaldırıldı", {
      description: managerId
        ? `${position.name} artık ${byId.get(managerId)?.name} yönetiminde`
        : `${position.name} artık kimseye bağlı değil`,
    });
    onSaved();
  }

  // Drawn from a card's bottom handle: that card becomes the manager of the one it reaches.
  const connect = ({ source, target }: Connection) => {
    if (byId.get(target)?.parent_position_id === source) return;
    void setManager(target, source);
  };
  const isValidConnection = (c: Connection | Edge) =>
    c.source !== c.target && !reportsTo(c.source, c.target);

  return (
    <Ctx.Provider value={{ data, canEdit, locationId, onAddPosition }}>
      <div className="flex flex-col overflow-hidden rounded-shell bg-surface shadow-(--shadow-shell) ring-1 ring-border/70 lg:flex-row">
        <div className="relative h-[62vh] min-h-[26rem] min-w-0 bg-background lg:flex-1 lg:h-[calc(100dvh-14rem)]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodeClick={(_, n) => n.type === "position" && setSelectedId(n.id)}
            onPaneClick={() => setSelectedId(null)}
            onConnect={connect}
            isValidConnection={isValidConnection}
            onEdgesDelete={(list) => list.forEach((e) => void setManager(e.target, null))}
            deleteKeyCode={canEdit ? ["Backspace", "Delete"] : null}
            nodesDraggable={false}
            nodesConnectable={canEdit}
            edgesFocusable={canEdit}
            connectionRadius={36}
            minZoom={0.2}
            maxZoom={1.75}
            onInit={(flow) => void showTop(flow)}
            proOptions={{ hideAttribution: true }}
            ariaLabelConfig={ARIA}
            className="org-chart"
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.2}
              color="var(--border)"
              bgColor="transparent"
            />
            <Panel position="top-left" className="!m-3">
              <Select
                value={locationId ?? ALL}
                onValueChange={(v) => setLocationId(v === ALL ? null : v)}
              >
                <SelectTrigger
                  aria-label="Lokasyona göre vurgula"
                  className="h-9 w-auto min-w-44 bg-background shadow-[var(--shadow-control)]"
                >
                  <MapPin className="size-4 text-foreground-muted" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Tüm lokasyonlar</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Panel>
            <Zoom />
          </ReactFlow>
        </div>

        <Inspector
          position={selected}
          data={data}
          canEdit={canEdit}
          onClose={() => setSelectedId(null)}
          onEdit={onEditPosition}
          onRemove={onRemovePosition}
        />
      </div>
    </Ctx.Provider>
  );
}

const ARIA = {
  "node.a11yDescription.default": "Seçmek için Enter veya Boşluk tuşuna basın.",
  "node.a11yDescription.keyboardDisabled": "Klavyeyle seçim kapalı.",
  "edge.a11yDescription.default":
    "Bağlantıyı seçmek için Enter, kaldırmak için Delete tuşuna basın.",
  "handle.ariaLabel": "Bağlantı noktası",
};

function Zoom() {
  const flow = useReactFlow<ChartNode, Edge>();
  const button =
    "grid size-9 place-items-center text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";
  return (
    <Panel
      position="top-right"
      className="!m-3 flex flex-col divide-y divide-border overflow-hidden rounded-control border border-border bg-background shadow-[var(--shadow-control)]"
    >
      <button
        type="button"
        className={button}
        aria-label="Yakınlaştır"
        onClick={() => flow.zoomIn()}
      >
        <Plus className="size-4" />
      </button>
      <button
        type="button"
        className={button}
        aria-label="Uzaklaştır"
        onClick={() => flow.zoomOut()}
      >
        <Minus className="size-4" />
      </button>
      <button
        type="button"
        className={button}
        aria-label="Şemayı ekrana sığdır"
        onClick={() => void showTop(flow)}
      >
        <Maximize className="size-4" />
      </button>
    </Panel>
  );
}

function DepartmentNode({ data }: NodeProps<ChartNode>) {
  const { data: org, canEdit, onAddPosition } = useChart();
  const dept = org.departments.find((d) => d.id === data.ref);
  const positions = org.positions.filter((p) => p.department_id === data.ref);
  const count = positions.length;
  const inColumn =
    org.teams.some((t) => t.department_id === data.ref) ||
    positions.some((p) => org.positions.some((x) => x.id === p.parent_position_id));
  return (
    <div className="h-full rounded-card border border-border bg-surface-muted">
      <div className="flex h-[3.25rem] items-center justify-between gap-2 border-b border-border/70 px-4">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-heading text-[0.9375rem] font-semibold tracking-[-0.01em]">
            {dept?.name}
          </span>
          <span className="text-xs text-foreground-muted tabular-nums">{count} pozisyon</span>
        </div>
        {canEdit && (
          <Button
            variant="ghost"
            size="sm"
            className="nodrag -mr-2 h-8 px-2"
            aria-label={`${dept?.name} departmanına pozisyon ekle`}
            onClick={() => onAddPosition(data.ref)}
          >
            <Plus />
          </Button>
        )}
      </div>
      {!inColumn && (
        <p className="px-4 pt-3 text-sm text-foreground-muted">
          {count ? "Görevleri en üst satırda" : "Henüz pozisyon yok"}
        </p>
      )}
    </div>
  );
}

function TeamNode({ data }: NodeProps<ChartNode>) {
  const { data: org } = useChart();
  const team = org.teams.find((t) => t.id === data.ref);
  const empty = !org.positions.some((p) => p.team_id === data.ref);
  return (
    <div className="h-full rounded-control border border-dashed border-border-strong/70 bg-surface">
      <div className="flex h-9 items-center px-3 text-xs font-semibold tracking-wide text-foreground-muted uppercase">
        <span className="truncate">{team?.name}</span>
      </div>
      {empty && <p className="px-3 text-sm text-foreground-muted">Ekipte pozisyon yok</p>}
    </div>
  );
}

function PositionNode({ data, selected }: NodeProps<ChartNode>) {
  const { data: org, canEdit, locationId } = useChart();
  const p = org.positions.find((x) => x.id === data.ref);
  if (!p) return null;
  const location = org.locations.find((l) => l.id === p.location_id);
  const faded = locationId !== null && p.location_id !== locationId;
  const staff = staffing(p.headcount, org.filled ? (org.filled[p.id] ?? 0) : null);
  const people = holders(org, p.id);
  const only = people.length === 1 ? people[0] : undefined;
  const handle = cn("org-handle", !canEdit && "!invisible");
  return (
    <div
      className={cn(
        "flex h-full items-center gap-3 rounded-control border bg-background px-3 transition-[opacity,border-color,box-shadow] duration-150",
        selected
          ? "border-primary shadow-[0_0_0_3px_var(--accent-soft)]"
          : "border-border shadow-[var(--shadow-control)] hover:border-border-strong",
        faded && "opacity-35",
      )}
    >
      <Handle type="target" position={Side.Top} id="in" className={handle} />
      <Handle type="target" position={Side.Left} id="rail-in" className="org-handle !invisible" />
      {only && <Avatar name={only.name} id={only.id} size={30} />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm leading-5 font-medium">{p.name}</p>
        <p
          className={cn(
            "truncate text-xs leading-5 tabular-nums",
            staff.over ? "font-medium text-warning" : "text-foreground-muted",
          )}
        >
          {only ? only.name : staff.text}
          {staff.over && <span className="sr-only"> (planlanandan fazla)</span>}
        </p>
      </div>
      {location && (
        <span
          title={location.name}
          className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[0.6875rem] font-medium tracking-wide text-foreground-muted"
        >
          {locationCode(location.name)}
        </span>
      )}
      <Handle
        type="source"
        position={Side.Bottom}
        id="out"
        className={handle}
        title={canEdit ? "Sürükleyip ona bağlı göreve bırakın" : undefined}
      />
      <Handle type="source" position={Side.Left} id="rail-out" className="org-handle !invisible" />
    </div>
  );
}

const NODE_TYPES = { department: DepartmentNode, team: TeamNode, position: PositionNode };

function Inspector({
  position: p,
  data,
  canEdit,
  onClose,
  onEdit,
  onRemove,
}: {
  position: Position | undefined;
  data: OrgData;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (p: Position) => void;
  onRemove: (p: Position) => void;
}) {
  if (!p)
    return (
      <aside className="flex flex-col gap-4 border-t border-border/70 p-5 text-sm text-foreground-muted lg:w-80 lg:border-t-0 lg:border-l">
        <div className="flex flex-col gap-1">
          <p className="font-medium text-foreground">Bir karta tıklayın</p>
          <p>O görevde kimler var, kime bağlı, burada görürsünüz.</p>
        </div>
        {canEdit && (
          <div className="flex flex-col gap-1">
            <p className="font-medium text-foreground">Yöneticiyi değiştirmek için</p>
            <p>
              Yöneticinin kartının altındaki noktayı tutun, ona bağlanacak karta kadar çekip
              bırakın.
            </p>
          </div>
        )}
      </aside>
    );
  const name = (list: { id: string; name: string }[], id: string | null) =>
    list.find((x) => x.id === id)?.name;
  const manager = data.positions.find((x) => x.id === p.parent_position_id);
  const people = holders(data, p.id);
  const reports = data.positions.filter((x) => x.parent_position_id === p.id);
  const open = data.filled ? (p.headcount ?? 0) - people.length : 0;
  const rows: [string, string | undefined][] = [
    ["Kime bağlı?", manager ? managerLabel(data, manager) : "Kimseye, en üstte"],
    ["Ona bağlı", reports.map((x) => x.name).join(", ") || "Kimse yok"],
    ["Departman", name(data.departments, p.department_id)],
    ["Ekip", name(data.teams, p.team_id)],
    ["Nerede?", name(data.locations, p.location_id)],
    ["Planlanan", p.headcount ? `${p.headcount} kişi` : "Sınır yok"],
  ];
  return (
    <aside
      aria-label={`${p.name} ayrıntıları`}
      className="flex flex-col gap-5 border-t border-border/70 p-5 lg:max-h-[calc(100dvh-14rem)] lg:w-80 lg:overflow-y-auto lg:border-t-0 lg:border-l"
    >
      <div className="flex items-start gap-3">
        <IconTile icon={UserRound} tone="accent" size="md" />
        <h3 className="min-w-0 flex-1 self-center font-heading text-lg leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
          {p.name}
        </h3>
        <Button variant="ghost" size="icon" className="-mr-2" aria-label="Kapat" onClick={onClose}>
          <X />
        </Button>
      </div>
      {data.filled && (
        <div className="flex flex-col gap-2">
          <p className="text-[0.8125rem] font-medium text-foreground-muted">
            Bu görevde çalışanlar
          </p>
          {people.length === 0 && <p className="text-sm">Henüz kimse yok</p>}
          <ul className="flex flex-col gap-2">
            {people.slice(0, SHOWN_PEOPLE).map((x) => (
              <li key={x.id} className="flex items-center gap-2.5 text-sm">
                <Avatar name={x.name} id={x.id} size={26} />
                <span className="truncate">{x.name}</span>
              </li>
            ))}
          </ul>
          {people.length > SHOWN_PEOPLE && (
            <p className="text-sm text-foreground-muted">
              ve {people.length - SHOWN_PEOPLE} kişi daha
            </p>
          )}
          {open > 0 && <p className="text-sm text-foreground-muted">{open} yer boş</p>}
          {p.headcount !== null && open < 0 && (
            <p className="text-sm font-medium text-warning">Planlanandan {-open} kişi fazla</p>
          )}
        </div>
      )}
      <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
        {rows.map(
          ([k, v]) =>
            v && (
              <div key={k} className="contents">
                <dt className="text-foreground-muted">{k}</dt>
                <dd className="[overflow-wrap:anywhere]">{v}</dd>
              </div>
            ),
        )}
      </dl>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => onEdit(p)}>
            <PencilLine />
            Düzenle
          </Button>
          <Button variant="ghost" size="sm" className="text-danger" onClick={() => onRemove(p)}>
            <Trash2 />
            Sil
          </Button>
        </div>
      )}
    </aside>
  );
}
const SHOWN_PEOPLE = 6;
