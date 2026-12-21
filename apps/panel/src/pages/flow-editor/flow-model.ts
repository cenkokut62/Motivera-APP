// Pure model of a flow definition for the editor (doc §8.1). The database (flow_validate) stays the
// judge; this only reads and rewrites the shapes the engine understands.

/** A copy of the object without the given keys. */
export function omit<T extends object>(o: T, ...keys: string[]): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as Partial<T>;
}

export type NodeType =
  "compute" | "condition" | "wait" | "notify" | "read" | "approval" | "rules" | "end";

export interface FlowNode {
  type: NodeType;
  [key: string]: unknown;
}

export interface FlowDef {
  start: string | null;
  nodes: Record<string, FlowNode>;
  form?: unknown;
  /** Canvas positions; ignored by the engine. */
  editor?: { positions: Record<string, { x: number; y: number }> };
}

export const NODE_LABEL: Record<NodeType, string> = {
  compute: "Hesapla",
  condition: "Koşul",
  wait: "Bekle",
  notify: "Bildirim",
  read: "Veri oku",
  approval: "Onay",
  rules: "Kural kontrolü",
  end: "Bitiş",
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
        ...Array.from({ length: n }, (_, i) => ({ id: `branch:${i}`, label: `Koşul ${i + 1}` })),
        { id: "else", label: "Değilse" },
      ];
    }
    case "approval":
      return [
        { id: "approved", label: "Onaylanırsa" },
        { id: "rejected", label: "Reddedilirse" },
      ];
    case "rules":
      return [
        { id: "pass", label: "Şartlar sağlanırsa" },
        { id: "reject", label: "Sağlanmazsa" },
        { id: "exception", label: "İstisna istenirse" },
      ];
    case "end":
      return [];
    default:
      return [{ id: "next", label: "Sonraki" }];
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
  notify: () => ({ channel: "email", template: "", to: { var: "vars.email" } }),
  read: () => ({ source: "employee", fields: {} }),
  approval: () => ({ approvers: [{ kind: "manager" }], quorum: "any" }),
  rules: () => ({ checks: [] }),
  end: () => ({ outcome: "approved" }),
};

export function newNodeId(def: FlowDef, type: NodeType): string {
  let n = 1;
  while (def.nodes[`${type}_${n}`]) n++;
  return `${type}_${n}`;
}

export function addNode(
  def: FlowDef,
  type: NodeType,
  pos: { x: number; y: number },
): { def: FlowDef; id: string } {
  const id = newNodeId(def, type);
  const next: FlowDef = {
    ...def,
    start: def.start ?? id,
    nodes: { ...def.nodes, [id]: { type, ...DEFAULTS[type]() } },
    editor: { positions: { ...def.editor?.positions, [id]: pos } },
  };
  return { def: next, id };
}

/** Removes a node and every link that pointed at it. */
export function removeNode(def: FlowDef, id: string): FlowDef {
  let next: FlowDef = { ...def, nodes: { ...def.nodes } };
  delete next.nodes[id];
  for (const l of linksOf(def))
    if (l.to === id && l.from !== id) next = setLink(next, l.from, l.port, null);
  const positions = omit(def.editor?.positions ?? {}, id) as Record<
    string,
    { x: number; y: number }
  >;
  next = { ...next, start: def.start === id ? null : def.start, editor: { positions } };
  return next;
}

/** Renames nothing; ids are stable. Layered left-to-right positions for nodes without one. */
export function layout(def: FlowDef): Record<string, { x: number; y: number }> {
  const known = def.editor?.positions ?? {};
  const depth: Record<string, number> = {};
  const queue: string[] = def.start && def.nodes[def.start] ? [def.start] : [];
  if (queue[0] !== undefined) depth[queue[0]] = 0;
  const links = linksOf(def);
  while (queue.length) {
    const id = queue.shift()!;
    for (const l of links)
      if (l.from === id && depth[l.to] === undefined) {
        depth[l.to] = depth[id]! + 1;
        queue.push(l.to);
      }
  }
  const rows: Record<number, number> = {};
  const out: Record<string, { x: number; y: number }> = {};
  let loose = Math.max(-1, ...Object.values(depth)) + 1;
  for (const id of Object.keys(def.nodes)) {
    const known1 = known[id];
    if (known1) {
      out[id] = known1;
      continue;
    }
    const d = depth[id] ?? loose++;
    rows[d] = (rows[d] ?? -1) + 1;
    out[id] = { x: d * 340, y: rows[d]! * 210 };
  }
  return out;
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
