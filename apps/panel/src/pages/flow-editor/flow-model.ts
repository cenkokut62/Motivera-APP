import { t } from "@motivera/ui/i18n";
// Pure model of a flow definition for the editor (doc §8.1). The database (flow_validate) stays the
// judge; this only reads and rewrites the shapes the engine understands.

/** A copy of the object without the given keys. */
export function omit<T extends object>(o: T, ...keys: string[]): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as Partial<T>;
}

export type NodeType =
  | "compute"
  | "condition"
  | "wait"
  | "notify"
  | "read"
  | "approval"
  | "task"
  | "ask"
  | "update"
  | "subflow"
  | "webhook"
  | "document"
  | "rules"
  | "end";

export interface FlowNode {
  type: NodeType;
  [key: string]: unknown;
}

export interface FlowDef {
  start: string | null;
  nodes: Record<string, FlowNode>;
  form?: unknown;
  /** What starts it; missing = the request form. */
  trigger?: Trigger;
  /** Canvas positions and the names people gave (node id or value ref → name); ignored by the engine. */
  editor?: { positions: Record<string, { x: number; y: number }>; names?: Record<string, string> };
}

export type Trigger =
  | { kind: "manual" | "hired" }
  | { kind: "status"; status: string }
  | { kind: "date"; field: string; offset_days: number };

export const TRIGGER_LABEL: Record<Trigger["kind"] | "form", string> = {
  form: t("Çalışan talep açınca"),
  manual: t("Yetkili elle başlatınca"),
  hired: t("Yeni çalışan eklenince"),
  status: t("Çalışanın durumu değişince"),
  date: t("Karttaki bir tarihe göre"),
};

export const DATE_FIELDS: [string, string][] = [
  ["contract_end_date", t("Sözleşme bitişi")],
  ["probation_end_date", t("Deneme süresi bitişi")],
  ["hire_date", t("İşe giriş")],
];

/** The definition with another way of starting; a request form goes with requests only. */
export function withTrigger(def: FlowDef, kind: Trigger["kind"] | "form"): FlowDef {
  const rest = omit(def, "trigger") as FlowDef;
  if (kind === "form") return rest;
  const trigger: Trigger =
    kind === "status"
      ? { kind, status: "leaving" }
      : kind === "date"
        ? { kind, field: "contract_end_date", offset_days: -30 }
        : { kind };
  return { ...(omit(rest, "form") as FlowDef), trigger };
}

/** What a flow without a version starts from: the manager decides, and both ends are there. */
export const STARTER: FlowDef = {
  start: "approval_1",
  nodes: {
    approval_1: {
      type: "approval",
      approvers: [{ kind: "manager" }],
      quorum: "any",
      approved: "end_1",
      rejected: "end_2",
    },
    end_1: { type: "end", outcome: "approved" },
    end_2: { type: "end", outcome: "rejected" },
  },
};

export const NODE_LABEL: Record<NodeType, string> = {
  compute: t("Hesapla"),
  condition: t("Duruma göre ayır"),
  wait: t("Bekle"),
  notify: t("Bildirim gönder"),
  read: t("Bilgi al"),
  approval: t("Onay iste"),
  task: t("Görev ata"),
  ask: t("Bilgi iste"),
  update: t("Personel kartını güncelle"),
  subflow: t("Başka bir akışı çalıştır"),
  webhook: t("Başka sisteme gönder"),
  document: t("Belge üret"),
  rules: t("Şartları kontrol et"),
  end: t("Bitir"),
};

export interface Port {
  /** "next", "else", "approved", "branch:0" … */
  id: string;
  label: string;
}

/** Outgoing connection points of a node. */
export function portsOf(node: FlowNode): Port[] {
  switch (node.type) {
    case "condition": {
      const n = Array.isArray(node.branches) ? node.branches.length : 0;
      return [
        ...Array.from({ length: n }, (_, i) => ({
          id: `branch:${i}`,
          label: t("{n}. durum", { n: i + 1 }),
        })),
        { id: "else", label: t("Diğer hâllerde") },
      ];
    }
    case "approval":
      return [
        { id: "approved", label: t("Onaylanırsa") },
        { id: "rejected", label: t("Reddedilirse") },
      ];
    case "rules":
      return [
        { id: "pass", label: t("Şartlar sağlanırsa") },
        { id: "reject", label: t("Sağlanmazsa") },
        { id: "exception", label: t("İstisna istenirse") },
      ];
    case "end":
      return [];
    default:
      return [{ id: "next", label: t("Sonraki") }];
  }
}

export function targetOf(node: FlowNode, port: string): string | null {
  if (port.startsWith("branch:")) {
    const b = (node.branches as { next?: string }[] | undefined)?.[Number(port.slice(7))];
    return b?.next ?? null;
  }
  const v = node[port];
  return typeof v === "string" && v !== "" ? v : null;
}

export interface Link {
  from: string;
  port: string;
  to: string;
}

export function linksOf(def: FlowDef): Link[] {
  const out: Link[] = [];
  for (const [id, node] of Object.entries(def.nodes))
    for (const p of portsOf(node)) {
      const to = targetOf(node, p.id);
      if (to) out.push({ from: id, port: p.id, to });
    }
  return out;
}

/** Points a port at a node (or clears it with null). Returns a new definition. */
export function setLink(def: FlowDef, from: string, port: string, to: string | null): FlowDef {
  const node = def.nodes[from];
  if (!node) return def;
  let next: FlowNode;
  if (port.startsWith("branch:")) {
    const i = Number(port.slice(7));
    const branches = ((node.branches as object[] | undefined) ?? []).map((b, j) =>
      j === i ? { ...b, next: to ?? undefined } : b,
    );
    next = { ...node, branches };
  } else {
    next = { ...node };
    if (to) next[port] = to;
    else delete next[port];
  }
  return { ...def, nodes: { ...def.nodes, [from]: next } };
}

const DEFAULTS: Record<NodeType, () => Omit<FlowNode, "type">> = {
  compute: () => ({ assign: {} }),
  condition: () => ({ branches: [{ when: true }] }),
  wait: () => ({ seconds: 3600 }),
  notify: () => ({ channel: "app", recipients: [{ kind: "subject" }], title: "" }),
  read: () => ({ source: "employee", fields: {} }),
  approval: () => ({ approvers: [{ kind: "manager" }], quorum: "any" }),
  task: () => ({
    assignee: [{ kind: "manager" }],
    title: "",
    sla: { hours: 48, mode: "business" },
  }),
  ask: () => ({
    assignee: [{ kind: "subject" }],
    title: "",
    sla: { hours: 48, mode: "business" },
    fields: [{ key: "cevap", label: "", type: "text", required: true }],
  }),
  update: () => ({ set: {} }),
  subflow: () => ({}),
  webhook: () => ({ fields: [] }),
  document: () => ({ title: "", text: "" }),
  rules: () => ({ checks: [] }),
  end: () => ({ outcome: "approved" }),
};

export function newNodeId(def: FlowDef, type: NodeType): string {
  let n = 1;
  while (def.nodes[`${type}_${n}`]) n++;
  return `${type}_${n}`;
}

type Positions = Record<string, { x: number; y: number }>;
const GAP_X = 44;
const GAP_Y = 48;

/** Card width: ways out sit side by side, so more of them need more room. */
export const cardWidth = (n: FlowNode) =>
  Math.max(264, portsOf(n).length * (n.type === "condition" ? 164 : 116));
/** About how tall a card is drawn; only spaces the rows. */
const cardHeight = (n: FlowNode) =>
  n.type === "condition" ? 176 : portsOf(n).length > 1 ? 132 : 92;

/** The exit a step's usual path takes. */
const PRIMARY: Partial<Record<NodeType, string | null>> = {
  condition: "else",
  approval: "approved",
  rules: "pass",
  end: null,
};
const primary = (type: NodeType) => (type in PRIMARY ? PRIMARY[type]! : "next");

const endOf = (def: FlowDef, outcome: string) =>
  Object.keys(def.nodes).find(
    (id) => def.nodes[id]!.type === "end" && def.nodes[id]!.outcome === outcome,
  );

/** Cards nobody moved are placed by `layout`; only a hand-made arrangement is kept up to date. */
const arranged = (def: FlowDef) => Object.keys(def.editor?.positions ?? {}).length > 0;
const withPositions = (def: FlowDef, positions: Positions): FlowDef => ({
  ...def,
  editor: { ...def.editor, positions },
});

/** Puts a ready node in front of another: whatever led there now leads to the new one. */
export function insertBefore(
  def: FlowDef,
  target: string,
  id: string,
  node: FlowNode,
  /** Only this link moves; without it every link to the target does. */
  only?: { from: string; port: string },
): FlowDef {
  let next: FlowDef = def;
  for (const l of linksOf(def))
    if (l.to === target && (!only || (l.from === only.from && l.port === only.port)))
      next = setLink(next, l.from, l.port, id);
  next = {
    ...next,
    start: !only && def.start === target ? id : def.start,
    nodes: { ...next.nodes, [id]: node },
  };
  if (!arranged(def)) return next;
  // Room for the new card: everything from the target down moves one row.
  const pos = layout(def);
  const at = pos[target]!;
  const row = cardHeight(node) + GAP_Y;
  const moved = Object.fromEntries(
    Object.entries(pos).map(([k, p]) => [k, p.y >= at.y ? { ...p, y: p.y + row } : p]),
  );
  return withPositions(next, { ...moved, [id]: at });
}

/**
 * Adds a step where it belongs: after the picked one, else checks at the start and approvals before the
 * approved end. Its other exits go to the rejected end, so the flow stays connected.
 */
export function addNode(
  def: FlowDef,
  type: NodeType,
  after: string | null,
): { def: FlowDef; id: string } {
  const id = newNodeId(def, type);
  let node: FlowNode = { type, ...DEFAULTS[type]() };
  // Two questions sharing a key would overwrite each other's answer.
  if (type === "ask")
    node.fields = (node.fields as object[]).map((f) => ({ ...f, key: `cevap_${id}` }));
  const out = primary(type);
  let next = def;
  if (out && (type === "approval" || type === "rules")) {
    let no = endOf(next, "rejected");
    if (!no) {
      no = newNodeId(next, "end");
      next = { ...next, nodes: { ...next.nodes, [no]: { type: "end", outcome: "rejected" } } };
    }
    node = { ...node, [type === "approval" ? "rejected" : "reject"]: no };
  }
  const from = after ? next.nodes[after] : undefined;
  const port = from && primary(from.type);
  const early = type === "rules" || type === "read" || type === "compute" || type === "condition";
  const target = port
    ? targetOf(from, port)
    : early || !endOf(next, "approved")
      ? next.start
      : endOf(next, "approved")!;
  if (!out || !target) {
    const pos = layout(next);
    const at = after ? pos[after] : undefined;
    next = { ...next, start: next.start ?? id, nodes: { ...next.nodes, [id]: node } };
    if (port && !target) next = setLink(next, after!, port, id);
    return {
      def:
        at && arranged(def)
          ? withPositions(next, { ...pos, [id]: { x: at.x + 320, y: at.y + 200 } })
          : next,
      id,
    };
  }
  node = { ...node, [out]: target };
  if (type === "condition") node.branches = [{ when: true, next: target }];
  return {
    def: insertBefore(next, target, id, node, port ? { from: after!, port } : undefined),
    id,
  };
}

/** Removes a node; what led to it now leads to the step that followed it. */
export function removeNode(def: FlowDef, id: string): FlowDef {
  const node = def.nodes[id];
  if (!node) return def;
  const port = primary(node.type);
  const follow = port ? targetOf(node, port) : null;
  const heir = follow === id ? null : follow;
  let next: FlowDef = { ...def, nodes: { ...def.nodes } };
  delete next.nodes[id];
  for (const l of linksOf(def))
    if (l.to === id && l.from !== id) next = setLink(next, l.from, l.port, heir);
  next = { ...next, start: def.start === id ? heir : def.start };
  return arranged(def) ? withPositions(next, omit(def.editor!.positions, id) as Positions) : next;
}

/**
 * Top-to-bottom positions for cards nobody moved: a card sits below everything that leads to it, near
 * what it follows. Rejected ends go to the right edge, so their many lines run beside the flow.
 */
export function layout(def: FlowDef): Positions {
  const known = def.editor?.positions ?? {};
  const ids = Object.keys(def.nodes);
  const links = linksOf(def).filter((l) => def.nodes[l.to]);
  const depth: Record<string, number> = {};
  const visit = (id: string, d: number, path: string[]) => {
    // A step that leads back to an earlier one does not push it down.
    if (path.includes(id) || (depth[id] ?? -1) >= d) return;
    depth[id] = d;
    for (const l of links) if (l.from === id) visit(l.to, d + 1, [...path, id]);
  };
  if (def.start && def.nodes[def.start]) visit(def.start, 0, []);
  let last = Math.max(-1, ...Object.values(depth));
  for (const id of ids) depth[id] ??= ++last;
  const no = (id: string) =>
    def.nodes[id]!.type === "end" && def.nodes[id]!.outcome === "rejected" ? 1 : 0;

  const out: Positions = {};
  const centre: Record<string, number> = {};
  let y = 0;
  let right = 0;
  for (let d = 0; d <= last; d++) {
    const row = ids
      .filter((id) => depth[id] === d)
      .map((id) => {
        const from = links
          .filter((l) => l.to === id && centre[l.from] !== undefined)
          .map((l) => {
            const ports = portsOf(def.nodes[l.from]!);
            const i = ports.findIndex((p) => p.id === l.port);
            const w = cardWidth(def.nodes[l.from]!);
            return centre[l.from]! + ((i + 0.5) / ports.length - 0.5) * w;
          });
        const want = from.length ? from.reduce((a, b) => a + b, 0) / from.length : 0;
        return { id, want, w: cardWidth(def.nodes[id]!) };
      })
      .sort((a, b) => no(a.id) - no(b.id) || a.want - b.want);
    if (!row.length) continue;
    const flow = row.filter((c) => !no(c.id));
    const width = flow.reduce((a, c) => a + c.w + GAP_X, -GAP_X);
    let x = flow.reduce((a, c) => a + c.want, 0) / (flow.length || 1) - width / 2;
    for (const c of row) {
      if (no(c.id)) x = Math.max(x, right + GAP_X);
      centre[c.id] = x + c.w / 2;
      out[c.id] = { x: Math.round(x), y };
      x += c.w + GAP_X;
      right = Math.max(right, x - GAP_X);
    }
    y += Math.max(...row.map((c) => cardHeight(def.nodes[c.id]!))) + GAP_Y;
  }
  return {
    ...out,
    ...(Object.fromEntries(ids.filter((k) => known[k]).map((k) => [k, known[k]])) as Positions),
  };
}

/** Nodes nothing reaches from the start (they never run). */
export function unreachable(def: FlowDef): string[] {
  if (!def.start || !def.nodes[def.start]) return Object.keys(def.nodes);
  const seen = new Set([def.start]);
  const links = linksOf(def);
  for (let grew = true; grew;) {
    grew = false;
    for (const l of links)
      if (seen.has(l.from) && !seen.has(l.to) && def.nodes[l.to]) {
        seen.add(l.to);
        grew = true;
      }
  }
  return Object.keys(def.nodes).filter((id) => !seen.has(id));
}

/** Whether every way from the start to `b` passes `a`, so what `a` collected is there. */
export function dominates(def: FlowDef, a: string, b: string): boolean {
  if (a === b || !def.nodes[a]) return false;
  if (def.start === a) return true;
  const nodes = omit(def.nodes, a) as FlowDef["nodes"];
  return !unreachable(def).includes(b) && unreachable({ ...def, nodes }).includes(b);
}

/** What a waiting step can wait for (private.flow_event_met). */
export const WAIT_EVENTS: Record<string, string> = {
  assets_returned: t("Kişi bütün zimmetlerini iade edene kadar"),
  documents_acknowledged: t("Kişi onay isteyen bütün evrakı onaylayana kadar"),
};

export interface RunStep {
  node: string;
  output?: { violations?: unknown[] } | null;
}

/**
 * The lines a dry run went along, as "from:port". Where several ways out lead to the same step and
 * the run does not say which one it took, none is marked.
 */
export function takenLines(def: FlowDef, steps: RunStep[]): Set<string> {
  const out = new Set<string>();
  const links = linksOf(def);
  steps.forEach((s, i) => {
    const to = steps.slice(i + 1).find((x) => x.node !== s.node)?.node;
    let found = links.filter((l) => l.from === s.node && l.to === to);
    if (found.length > 1 && def.nodes[s.node]?.type === "rules" && s.output?.violations) {
      const failed = s.output.violations.length > 0;
      found = found.filter((l) => (failed ? l.port !== "pass" : l.port === "pass"));
    }
    if (found.length === 1) out.add(`${found[0]!.from}:${found[0]!.port}`);
  });
  return out;
}
