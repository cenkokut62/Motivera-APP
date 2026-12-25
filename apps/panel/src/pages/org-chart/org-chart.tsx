import {
  Avatar,
  AvatarStack,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import {
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Panel,
  Position as Side,
} from "@xyflow/react";
import { MapPin, Plus } from "@motivera/ui/icons";
import { createContext, useContext, useMemo, useState } from "react";
import { useRemScale } from "../../lib/rem-scale";
import { supabase } from "../../lib/supabase";
import { holders } from "../org-health";
import type { OrgData } from "../organization";
import { ChartCanvas } from "./chart-canvas";
import { layoutOrg, locationCode, staffing } from "./layout";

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
export function OrgChart({
  data,
  organizationId,
  canEdit,
  selected,
  onSelect,
  onAddPosition,
  onSaved,
}: {
  data: OrgData;
  organizationId: string;
  canEdit: boolean;
  /** A position id, or "d:" and a department id. */
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAddPosition: (departmentId: string) => void;
  onSaved: () => void;
}) {
  const [locationId, setLocationId] = useState<string | null>(null);
  const locations = data.locations.filter((l) => l.organization_id === organizationId);
  const byId = useMemo(() => new Map(data.positions.map((p) => [p.id, p])), [data]);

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
        selectable: n.type !== "team",
        connectable: canEdit && n.type === "position",
        draggable: false,
        selected: n.id === selected,
        ariaLabel:
          n.type === "position"
            ? `${byId.get(n.ref)?.name ?? ""} pozisyonu`
            : n.type === "department"
              ? `${data.departments.find((d) => d.id === n.ref)?.name ?? ""} departmanı`
              : undefined,
      })),
      edges: laid.edges.map((e): Edge => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.rail ? "rail-out" : "out",
        targetHandle: e.rail ? "rail-in" : "in",
        deletable: canEdit,
        ariaLabel: `${byId.get(e.target)?.name} → ${byId.get(e.source)?.name}`,
      })),
    };
  }, [data, organizationId, canEdit, selected, byId, rem]);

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

  return (
    <Ctx.Provider value={{ data, canEdit, locationId, onAddPosition }}>
      <ChartCanvas
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        canEdit={canEdit}
        selected={selected}
        onSelect={onSelect}
        // Drawn from a card's bottom handle: that card becomes the manager of the one it reaches.
        onConnect={(source, target) => {
          if (byId.get(target)?.parent_position_id !== source) void setManager(target, source);
        }}
        canConnect={(source, target) => source !== target && !reportsTo(source, target)}
        onUnlink={(id) => void setManager(id, null)}
        start={{ y: locations.length ? 72 : 24 }}
      >
        {locations.length > 0 && (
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
        )}
      </ChartCanvas>
    </Ctx.Provider>
  );
}

function DepartmentNode({ data, selected }: NodeProps<ChartNode>) {
  const { data: org, canEdit, onAddPosition } = useChart();
  const dept = org.departments.find((d) => d.id === data.ref);
  const positions = org.positions.filter((p) => p.department_id === data.ref);
  const count = positions.length;
  const inColumn =
    org.teams.some((t) => t.department_id === data.ref) ||
    positions.some((p) => org.positions.some((x) => x.id === p.parent_position_id));
  return (
    <div
      className={cn(
        "h-full cursor-pointer rounded-card border bg-surface",
        selected ? "border-ink ring-1 ring-ink" : "border-border hover:border-border-strong/60",
      )}
    >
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
            onClick={(e) => {
              e.stopPropagation();
              onAddPosition(data.ref);
            }}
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
    <div className="h-full rounded-control border border-dashed border-border-strong/70 bg-surface-muted">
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
        "flex h-full cursor-pointer items-center gap-3 rounded-control border bg-background px-3 transition-[opacity,border-color,box-shadow] duration-150",
        selected
          ? "border-ink ring-1 ring-ink"
          : "border-border shadow-[var(--shadow-control)] hover:border-border-strong",
        faded && "opacity-35",
      )}
    >
      <Handle type="target" position={Side.Top} id="in" className={handle} />
      <Handle type="target" position={Side.Left} id="rail-in" className="org-handle !invisible" />
      {only ? (
        <Avatar name={only.name} id={only.id} size={30} />
      ) : (
        <AvatarStack people={people} max={2} size={26} />
      )}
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
