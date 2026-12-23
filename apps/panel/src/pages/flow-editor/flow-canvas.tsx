import "@xyflow/react/dist/base.css";
import { cn } from "@motivera/ui";
import {
  Background,
  BackgroundVariant,
  type Connection,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Position as Side,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import { useImperativeHandle, useMemo, type Ref } from "react";
import { useRemScale } from "../../lib/rem-scale";
import {
  type FlowDef,
  type FlowNode,
  NODE_LABEL,
  layout,
  linksOf,
  portsOf,
  setLink,
  unreachable,
} from "./flow-model";

type CardData = { id: string; node: FlowNode; start: boolean; lost: boolean; broken: boolean };
type CardNode = Node<CardData, "card">;

function summary(n: FlowNode): string {
  const o = n as Record<string, unknown>;
  const len = (k: string) =>
    Array.isArray(o[k]) ? (o[k] as unknown[]).length : Object.keys((o[k] as object) ?? {}).length;
  switch (n.type) {
    case "compute":
      return `${len("assign")} değer hesaplanır`;
    case "condition":
      return `${len("branches")} koşul`;
    case "wait":
      return "seconds" in o ? "Süre bekler" : "Tarihe kadar bekler";
    case "notify":
      return `${String(o.channel)} · ${String(o.template || "şablon seçilmedi")}`;
    case "read":
      return `${String(o.source)} okunur`;
    case "approval":
      return `${len("approvers")} onaylayıcı`;
    case "rules":
      return `${len("checks")} kural`;
    case "end":
      return (
        (
          { approved: "Onaylandı", rejected: "Reddedildi", completed: "Tamamlandı" } as Record<
            string,
            string
          >
        )[String(o.outcome)] ?? ""
      );
  }
}

function Card({ data, selected }: NodeProps<CardNode>) {
  const ports = portsOf(data.node);
  return (
    <div
      className={cn(
        "w-60 rounded-card border bg-surface text-sm shadow-(--shadow-card,none)",
        selected ? "border-primary ring-2 ring-primary/30" : "border-border",
        data.broken && "border-danger",
      )}
    >
      <Handle
        type="target"
        position={Side.Left}
        className="!size-3 !border-2 !border-surface !bg-primary"
      />
      <div className="flex flex-col gap-0.5 px-3 pt-2.5 pb-2">
        <span className="text-[0.6875rem] font-semibold tracking-wide text-foreground-muted uppercase">
          {NODE_LABEL[data.node.type]}
          {data.start && " · başlangıç"}
        </span>
        <span className="truncate font-medium">{data.id}</span>
        <span className="truncate text-foreground-muted">{summary(data.node)}</span>
        {data.lost && (
          <span className="text-[0.75rem] text-warning">Başlangıçtan bu adıma ulaşılamıyor</span>
        )}
      </div>
      {ports.length > 0 && (
        <ul className="border-t border-border">
          {ports.map((p) => (
            <li
              key={p.id}
              className="relative px-3 py-1.5 text-right text-[0.8125rem] text-foreground-muted"
            >
              {p.label}
              <Handle
                id={p.id}
                type="source"
                position={Side.Right}
                className="!size-3 !border-2 !border-surface !bg-primary"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NODE_TYPES = { card: Card };

export interface CanvasHandle {
  /** Flow coordinates at the middle of the visible canvas. */
  center(): { x: number; y: number };
}

function Inner({
  def,
  onDef,
  selected,
  onSelect,
  problem,
  handle,
}: {
  def: FlowDef;
  onDef: (d: FlowDef) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Id of the node the database complained about, if the message names one. */
  problem: string | null;
  handle: Ref<CanvasHandle>;
}) {
  const rf = useReactFlow();
  // Saved positions are for a 16px root.
  const rem = useRemScale();
  const scaled = (p: { x: number; y: number }, by: number) => ({ x: p.x * by, y: p.y * by });
  useImperativeHandle(handle, () => ({
    center: () => {
      const el = document.querySelector(".flow-canvas")?.getBoundingClientRect();
      const at = rf.screenToFlowPosition({
        x: (el?.left ?? 0) + (el?.width ?? 600) / 2,
        y: (el?.top ?? 0) + (el?.height ?? 400) / 2,
      });
      return scaled(at, 1 / rem);
    },
  }));
  const pos = useMemo(() => layout(def), [def]);
  const lost = useMemo(() => new Set(unreachable(def)), [def]);
  const nodes: CardNode[] = Object.entries(def.nodes).map(([id, node]) => ({
    id,
    type: "card",
    position: scaled(pos[id]!, rem),
    selected: id === selected,
    data: { id, node, start: def.start === id, lost: lost.has(id), broken: id === problem },
  }));
  const labels = new Map(Object.entries(def.nodes).map(([id, n]) => [id, portsOf(n)]));
  const edges: Edge[] = linksOf(def).map((l) => ({
    id: `${l.from}:${l.port}`,
    source: l.from,
    sourceHandle: l.port,
    target: l.to,
    label: labels.get(l.from)?.find((p) => p.id === l.port)?.label,
    labelBgPadding: [6, 3],
    labelBgBorderRadius: 4,
    labelBgStyle: { fill: "var(--color-surface)" },
    labelStyle: { fontSize: "0.75rem", fill: "var(--color-foreground-muted)" },
    style: { strokeWidth: 1.6 },
  }));
  const connect = (c: Connection) => {
    if (c.source && c.sourceHandle && c.target)
      onDef(setLink(def, c.source, c.sourceHandle, c.target));
  };
  return (
    <ReactFlow
      className="flow-canvas"
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      onConnect={connect}
      onNodeClick={(_, n) => onSelect(n.id)}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_, n) =>
        onDef({ ...def, editor: { positions: { ...pos, [n.id]: scaled(n.position, 1 / rem) } } })
      }
      onEdgesDelete={(list) => {
        let d = def;
        for (const e of list) if (e.sourceHandle) d = setLink(d, e.source, e.sourceHandle, null);
        onDef(d);
      }}
      deleteKeyCode={["Backspace", "Delete"]}
      nodesDraggable
      maxZoom={1.5}
      fitView
      fitViewOptions={{ padding: 0.2, minZoom: 0.6, maxZoom: 1 }}
      minZoom={0.3}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
    </ReactFlow>
  );
}

export { Inner as FlowCanvasInner };
