import { t } from "@motivera/ui/i18n";
import "@xyflow/react/dist/base.css";
import { Button, cn } from "@motivera/ui";
import { Maximize, Minus, Plus } from "@motivera/ui/icons";
import {
  Background,
  BackgroundVariant,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

const READABLE = 0.9;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Props {
  nodes: Node[];
  edges: Edge[];
  nodeTypes: NodeTypes;
  canEdit: boolean;
  /** The chosen card; brought into sight when it is not. */
  selected: string | null;
  onSelect: (id: string | null) => void;
  onConnect: (source: string, target: string) => void;
  canConnect: (source: string, target: string) => boolean;
  /** A line was removed: its lower end is on its own. */
  onUnlink: (target: string) => void;
  /** Where the first card starts; without x the chart is centred. */
  start: { x?: number; y: number };
  children?: ReactNode;
}

/** The canvas the structure chart is drawn on; same feel as the flow editor. */
export function ChartCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

function Inner({
  nodes,
  edges,
  nodeTypes,
  canEdit,
  selected,
  onSelect,
  onConnect,
  canConnect,
  onUnlink,
  start,
  children,
}: Props) {
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<string | null>(null);
  const glide = () => (calm() ? 0 : 300);

  /** The cards that stand on the canvas themselves; the others are inside them. */
  const area = useMemo(() => {
    const top = nodes.filter((n) => !n.parentId);
    return {
      left: Math.min(0, ...top.map((n) => n.position.x)),
      right: Math.max(0, ...top.map((n) => n.position.x + (n.width ?? 0))),
      bottom: Math.max(0, ...top.map((n) => n.position.y + (n.height ?? 0))),
    };
  }, [nodes]);
  // A tab that is just opening has no size yet.
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(() =>
      setSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  // Text stays readable on first load; a big chart is scrolled rather than shrunk.
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (!size.width || placed) return;
    const span = Math.max(area.right - area.left, 1);
    const zoom = Math.min(1, Math.max(READABLE, (size.width - 48) / span));
    const x = start.x ?? size.width / 2 - ((area.left + area.right) / 2) * zoom;
    void rf.setViewport({ x, y: start.y, zoom }).then(() => setPlaced(true));
  }, [rf, placed, size.width, area, start.x, start.y]);
  // Scrolling stops at the edge of the chart; only a chart smaller than the canvas leaves it empty.
  const extent = useMemo(
    (): [[number, number], [number, number]] => [
      [area.left - 200, -120],
      [
        Math.max(area.right + 200, area.left - 200 + size.width / READABLE),
        Math.max(area.bottom + 120, size.height / READABLE - 120),
      ],
    ],
    [area, size],
  );

  // Chosen from the list or just added: it must be in sight.
  const there = nodes.some((n) => n.id === selected);
  useEffect(() => {
    if (!placed || !selected || !there) return;
    const t = setTimeout(() => {
      const node = rf.getInternalNode(selected);
      const el = box.current;
      if (!node || !el) return;
      const { x, y, zoom } = rf.getViewport();
      const left = node.internals.positionAbsolute.x * zoom + x;
      const top = node.internals.positionAbsolute.y * zoom + y;
      const inside =
        left >= 0 && top >= 0 && left + 200 * zoom <= el.clientWidth && top + 60 <= el.clientHeight;
      if (inside) return;
      void rf.fitView({
        nodes: [{ id: selected }],
        minZoom: zoom,
        maxZoom: zoom,
        duration: glide(),
      });
    }, 60);
    return () => clearTimeout(t);
  }, [rf, placed, selected, there]);

  const tools = [
    { label: t("Yakınlaştır"), icon: <Plus />, run: () => void rf.zoomIn() },
    { label: t("Uzaklaştır"), icon: <Minus />, run: () => void rf.zoomOut() },
    {
      label: t("Tümünü göster"),
      icon: <Maximize />,
      run: () => void rf.fitView({ padding: 0.06, minZoom: 0.2, maxZoom: 1, duration: glide() }),
    },
  ];
  return (
    <div className="h-[clamp(28rem,calc(100vh-15rem),52rem)] overflow-hidden rounded-card border border-border bg-surface-muted">
      <ReactFlow
        ref={box}
        // The delete key is for the chosen line only: a card would take all its lines along.
        nodes={nodes.map((n) => ({ ...n, deletable: false }))}
        edges={edges.map((e) => ({
          ...e,
          type: "smoothstep",
          selected: e.id === line,
          className: cn(
            "org-edge",
            (e.source === selected || e.target === selected) && "org-edge-active",
          ),
        }))}
        nodeTypes={nodeTypes}
        // Mouse and keyboard both choose cards and lines through these.
        onNodesChange={(changes) => {
          const on = changes.getByType("select").find((c) => c.selected);
          if (on) onSelect(on.id);
        }}
        onEdgesChange={(changes) => {
          const lines = changes.getByType("select");
          if (lines.length) setLine(lines.find((c) => c.selected)?.id ?? null);
        }}
        onPaneClick={() => onSelect(null)}
        onConnect={(c: Connection) => onConnect(c.source, c.target)}
        isValidConnection={(c) => canConnect(c.source, c.target)}
        onEdgesDelete={(list) => {
          setLine(null);
          list.forEach((e) => onUnlink(e.target));
        }}
        deleteKeyCode={canEdit ? ["Backspace", "Delete"] : null} // i18n-stored
        nodesDraggable={false}
        nodesConnectable={canEdit}
        edgesFocusable={canEdit}
        connectionRadius={36}
        panOnScroll
        translateExtent={extent}
        minZoom={0.2}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
        ariaLabelConfig={ARIA}
        className="org-chart"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color="var(--border-strong)"
          bgColor="transparent"
        />
        {children}
        <Panel position="bottom-left" className="flex gap-1.5">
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
        </Panel>
      </ReactFlow>
    </div>
  );
}

const ARIA = {
  "node.a11yDescription.default": t("Seçmek için Enter veya Boşluk tuşuna basın."),
  "node.a11yDescription.keyboardDisabled": t("Klavyeyle seçim kapalı."),
  "edge.a11yDescription.default": t(
    "Bağlantıyı seçmek için Enter, kaldırmak için Delete tuşuna basın.",
  ),
  "handle.ariaLabel": t("Bağlantı noktası"),
};
