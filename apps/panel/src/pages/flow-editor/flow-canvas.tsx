import { t } from "@motivera/ui/i18n";
import "@xyflow/react/dist/base.css";
import { Button, IconTile, cn } from "@motivera/ui";
import { Minus, Plus } from "@motivera/ui/icons";
import {
  Background,
  BaseEdge,
  type EdgeProps,
  getSmoothStepPath,
  BackgroundVariant,
  type Connection,
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Panel,
  Position as Side,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import { LayoutGrid, Maximize, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRemScale } from "../../lib/rem-scale";
import type { ExprContext } from "./expr";
import {
  type FlowDef,
  type FlowNode,
  type Port,
  type RunStep,
  cardWidth,
  layout,
  linksOf,
  portsOf,
  setLink,
  takenLines,
  targetOf,
  unreachable,
} from "./flow-model";
import { exitsOf, summaryOf, titlesOf } from "./flow-text";
import type { Lookups } from "./flow-values";
import { stepIcon } from "./step-icons";

type CardData = {
  node: FlowNode;
  title: string;
  summary: string;
  exits: (Port & { detail?: string; ends?: boolean })[];
  start: boolean;
  lost: boolean;
  broken: boolean;
  /** On the way a dry run took, or off it. */
  trail?: boolean;
};
type CardNode = Node<CardData, "card">;

const HANDLE = "!size-3 !rounded-full !border-2 !border-surface !bg-ink";

function Card({ data, selected }: NodeProps<CardNode>) {
  const { node } = data;
  const tone =
    node.type !== "end"
      ? "neutral"
      : node.outcome === "approved"
        ? "success"
        : node.outcome === "rejected"
          ? "danger"
          : "neutral";
  return (
    <div
      // Saved positions and widths are for a 16px root.
      style={{ width: `${cardWidth(node) / 16}rem` }}
      className={cn(
        "cursor-pointer rounded-card border bg-surface text-sm shadow-(--shadow-control)",
        selected ? "border-ink ring-1 ring-ink" : "border-border hover:border-border-strong/60",
        data.broken && !selected && "border-danger",
        data.trail === true && "border-primary ring-2 ring-primary",
        data.trail === false && "opacity-40",
      )}
    >
      <Handle type="target" position={Side.Top} className={HANDLE} />
      <div className="flex items-start gap-2.5 p-3">
        <IconTile icon={stepIcon(node)} tone={tone} />
        <div className="flex min-w-0 flex-1 flex-col">
          {data.start && (
            <span className="text-xs text-foreground-muted">{t("Talep buradan başlar")}</span>
          )}
          <span className="leading-snug font-medium">{data.title}</span>
          <span className="line-clamp-2 text-[0.8125rem] text-foreground-muted">
            {data.summary}
          </span>
          {data.lost && <span className="text-xs text-warning">{t("Bu adıma giden yol yok")}</span>}
          {data.broken && <span className="text-xs text-danger">{t("Eksik var")}</span>}
        </div>
      </div>
      {data.exits.length === 1 && (
        <Handle
          id={data.exits[0]!.id}
          type="source"
          position={Side.Bottom}
          className={HANDLE}
          aria-label={data.exits[0]!.label}
        />
      )}
      {data.exits.length > 1 && (
        <ul className="flex divide-x divide-border border-t border-border">
          {data.exits.map((p) => (
            <li
              key={p.id}
              title={p.detail}
              className="relative flex min-w-0 flex-1 basis-0 items-start justify-center px-2 pt-1.5 pb-2.5 text-center text-xs text-foreground-muted"
            >
              <span className="flex flex-col">
                <span className="line-clamp-4">{p.detail ?? p.label}</span>
                {p.ends && <span className="text-danger">{t("Talep reddedilir")}</span>}
              </span>
              <Handle
                id={p.id}
                type="source"
                position={Side.Bottom}
                className={cn(HANDLE, p.ends && "!bg-danger")}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A rejecting line turns right below its own card and then runs down the right edge, where the
 * rejected ends sit; halfway down it would pass under other cards and read as leaving them.
 */
function NoEdge(p: EdgeProps) {
  const [path, labelX, labelY] = getSmoothStepPath({
    ...p,
    borderRadius: 14,
    centerY: p.sourceY + 22,
  });
  // Only what a path and its label take; the rest of the edge's props would land on the DOM.
  const { id, style, markerStart, markerEnd, interactionWidth } = p;
  const { label, labelStyle, labelShowBg, labelBgStyle, labelBgPadding, labelBgBorderRadius } = p;
  return (
    <BaseEdge
      {...{ id, style, markerStart, markerEnd, interactionWidth }}
      {...{ label, labelStyle, labelShowBg, labelBgStyle, labelBgPadding, labelBgBorderRadius }}
      path={path}
      labelX={labelX}
      labelY={labelY}
    />
  );
}

const NODE_TYPES = { card: Card };
const EDGE_TYPES = { no: NoEdge };
const FIT = { padding: 0.06, minZoom: 0.3, maxZoom: 1 };
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Inner({
  def,
  onDef,
  selected,
  onSelect,
  names,
  lookups,
  problems,
  canEdit = true,
  trail,
  history,
}: {
  def: FlowDef;
  onDef: (d: FlowDef) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  names: ExprContext;
  lookups: Lookups;
  /** Steps with something missing. */
  problems: ReadonlySet<string>;
  canEdit?: boolean;
  /** Steps a dry run went through, in order. */
  trail?: RunStep[] | null;
  history?: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };
}) {
  const rf = useReactFlow();
  // Saved positions are for a 16px root.
  const rem = useRemScale();
  const scaled = (p: { x: number; y: number }, by: number) => ({ x: p.x * by, y: p.y * by });
  const pos = useMemo(() => layout(def), [def]);
  const lost = useMemo(() => new Set(unreachable(def)), [def]);
  const titles = useMemo(() => titlesOf(def, lookups), [def, lookups]);
  /** Ways out that reject the request: drawn dashed and red, so they do not read as the real path. */
  const rejects = (from: string, port: string) => {
    const n = def.nodes[from]!;
    const to = def.nodes[targetOf(n, port) ?? ""];
    return portsOf(n).length > 1 && to?.type === "end" && to.outcome === "rejected";
  };
  // Scrolling stops at the edge of the flow instead of leaving an empty canvas.
  const extent = useMemo((): [[number, number], [number, number]] => {
    const xs = Object.values(pos).map((p) => p.x * rem);
    const ys = Object.values(pos).map((p) => p.y * rem);
    return [
      [Math.min(0, ...xs) - 500, Math.min(0, ...ys) - 60],
      [Math.max(0, ...xs) + 900, Math.max(0, ...ys) + 700],
    ];
  }, [pos, rem]);
  const nodes: CardNode[] = Object.entries(def.nodes).map(([id, node]) => ({
    id,
    type: "card",
    position: scaled(pos[id]!, rem),
    selected: id === selected,
    // Steps are removed with their own button, which reconnects the path; the key is for lines only.
    deletable: false,
    data: {
      node,
      title: titles[id]!,
      summary: summaryOf(node, names, lookups),
      exits: exitsOf(node, names).map((p) => ({ ...p, ends: rejects(id, p.id) })),
      start: def.start === id,
      lost: lost.has(id),
      broken: problems.has(id),
      trail: trail ? trail.some((s) => s.node === id) : undefined,
    },
  }));
  const [line, setLine] = useState<string | null>(null);
  const lines = useMemo(() => (trail ? takenLines(def, trail) : null), [def, trail]);
  const edges: Edge[] = linksOf(def).map((l) => {
    const id = `${l.from}:${l.port}`;
    const no = rejects(l.from, l.port);
    const taken = lines?.has(id) ?? false;
    const color =
      line === id || taken
        ? "var(--color-primary)"
        : no
          ? "var(--color-danger)"
          : "var(--color-border-strong)";
    const approval = def.nodes[l.from]!.type === "approval";
    return {
      id,
      selected: line === id,
      source: l.from,
      sourceHandle: l.port,
      target: l.to,
      type: no ? "no" : "smoothstep",
      pathOptions: { borderRadius: 14 },
      label: approval
        ? l.port === "approved"
          ? t("Onay", undefined, "line")
          : t("Red")
        : undefined,
      labelStyle: { fill: color, fontSize: "0.75rem", fontWeight: 600 },
      labelBgStyle: { fill: "var(--color-surface)" },
      labelBgPadding: [8, 4] as [number, number],
      labelBgBorderRadius: 8,
      markerEnd: { type: MarkerType.ArrowClosed, color },
      style: {
        stroke: color,
        strokeWidth: line === id || taken ? 2.5 : 1.5,
        strokeDasharray: no && !taken ? "6 4" : undefined,
        opacity: trail && !taken ? 0.3 : 1,
      },
    };
  });

  const box = useRef<HTMLDivElement>(null);
  const glide = () => (calm() ? 0 : 300);
  const fit = () => void rf.fitView({ ...FIT, duration: glide() });
  /** Opens at the first step in a readable size; a long flow is scrolled, not shrunk. */
  const top = () => {
    const all = rf.getNodesBounds(rf.getNodes());
    const width = box.current?.clientWidth ?? 800;
    const zoom = Math.min(1, Math.max(0.8, (width - 48) / Math.max(all.width, 1)));
    // Too wide even so: start from the first step instead of the middle.
    const first = rf.getNode(def.start ?? "");
    const wide = all.width * zoom > width;
    const mid =
      wide && first ? first.position.x + (first.measured?.width ?? 264) / 2 : all.x + all.width / 2;
    void rf.setViewport({ x: width / 2 - mid * zoom, y: 24 - all.y * zoom, zoom });
  };
  // A step that was just added must be in sight.
  const count = nodes.length;
  const last = useRef(count);
  useEffect(() => {
    const grew = count > last.current;
    last.current = count;
    if (!grew || !selected) return;
    const timer = setTimeout(
      () =>
        void rf.fitView({
          nodes: [{ id: selected }],
          minZoom: rf.getZoom(),
          maxZoom: rf.getZoom(),
          duration: glide(),
        }),
      60,
    );
    return () => clearTimeout(timer);
  });

  const connect = (c: Connection) => {
    if (c.source && c.sourceHandle && c.target && c.source !== c.target)
      onDef(setLink(def, c.source, c.sourceHandle, c.target));
  };
  const tools = [
    { label: t("Yakınlaştır"), icon: <Plus />, run: () => void rf.zoomIn() },
    { label: t("Uzaklaştır"), icon: <Minus />, run: () => void rf.zoomOut() },
    { label: t("Tümünü göster"), icon: <Maximize />, run: fit },
  ];
  return (
    <ReactFlow
      ref={box}
      onInit={() => requestAnimationFrame(top)}
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      onConnect={connect}
      onNodeClick={(_, n) => onSelect(n.id)}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_, n) =>
        onDef({
          ...def,
          editor: { ...def.editor, positions: { ...pos, [n.id]: scaled(n.position, 1 / rem) } },
        })
      }
      onEdgesChange={(changes) => {
        const lines = changes.getByType("select");
        if (lines.length) setLine(lines.find((c) => c.selected)?.id ?? null);
      }}
      onEdgesDelete={(list) => {
        setLine(null);
        let d = def;
        for (const e of list) if (e.sourceHandle) d = setLink(d, e.source, e.sourceHandle, null);
        onDef(d);
      }}
      deleteKeyCode={canEdit ? ["Backspace", "Delete"] : null} // i18n-stored
      nodesDraggable={canEdit}
      nodesConnectable={canEdit}
      // The wheel moves along the flow; ctrl or pinch zooms.
      panOnScroll
      elevateNodesOnSelect={false}
      translateExtent={extent}
      maxZoom={1.5}
      minZoom={0.2}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
      <Panel position="bottom-left" className="flex gap-1.5 rounded-full bg-surface p-1">
        {tools.map((t) => (
          <Button
            key={t.label}
            variant="secondary"
            size="icon-sm"
            aria-label={t.label}
            onClick={t.run}
          >
            {t.icon}
          </Button>
        ))}
        {canEdit && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onDef({ ...def, editor: { ...def.editor, positions: {} } });
              setTimeout(top, 60);
            }}
          >
            <LayoutGrid />
            {t("Düzenle")}
          </Button>
        )}
        {canEdit && history && (
          <>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label={t("Geri al")}
              title="Ctrl+Z" // i18n-stored
              disabled={!history.canUndo}
              onClick={history.undo}
            >
              <Undo2 />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label={t("İleri al")}
              title="Ctrl+Y" // i18n-stored
              disabled={!history.canRedo}
              onClick={history.redo}
            >
              <Redo2 />
            </Button>
          </>
        )}
      </Panel>
    </ReactFlow>
  );
}

export { Inner as FlowCanvasInner };
