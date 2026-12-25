import type { OrgData } from "../organization";

type Position = OrgData["positions"][number];

// Sizes in flow units (px at 100 %).
export const CARD_H = 64;
export const ROOT_W = 256;
const GAP = 12;
const PAD = 16;
const TEAM_PAD = 8;
const DEPT_HEAD = 52;
const TEAM_HEAD = 36;
const COL_W = 288;
const COL_GAP = 32;
const ROOT_GAP = 24;
const ROW_GAP = 120;
const EMPTY_H = 40;

export interface LaidNode {
  id: string;
  type: "department" | "team" | "position";
  parentId?: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  /** Department, team or position id in the data. */
  ref: string;
}

export interface LaidEdge {
  id: string;
  /** Manager position id. */
  source: string;
  /** Reporting position id. */
  target: string;
  /** Same department column: a rail on the left. Otherwise from the bottom to the top. */
  rail: boolean;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "tr");

/**
 * Columns per department, teams nested inside, and the positions nobody reports to on a row above.
 * Inside a column, positions sort by their depth in the reporting chain, then by name.
 */
export function layoutOrg(data: OrgData, organizationId: string) {
  const departments = data.departments
    .filter((d) => d.organization_id === organizationId)
    .sort(byName);
  const inOrg = new Set(departments.map((d) => d.id));
  const positions = data.positions.filter((p) => inOrg.has(p.department_id));
  const byId = new Map(positions.map((p) => [p.id, p]));

  // A manager in another organization does not draw here: the position starts a chain of its own.
  const isRoot = (p: Position) => !p.parent_position_id || !byId.has(p.parent_position_id);
  const depthCache = new Map<string, number>();
  const depth = (p: Position): number => {
    const known = depthCache.get(p.id);
    if (known !== undefined) return known;
    depthCache.set(p.id, 0); // guards a cycle the database should never hold
    const d = isRoot(p) ? 0 : depth(byId.get(p.parent_position_id!)!) + 1;
    depthCache.set(p.id, d);
    return d;
  };
  const ordered = (list: Position[]) =>
    [...list].sort((a, b) => depth(a) - depth(b) || byName(a, b));

  const nodes: LaidNode[] = [];
  const roots = ordered(positions.filter(isRoot));
  const columnsWidth = Math.max(departments.length * (COL_W + COL_GAP) - COL_GAP, 0);
  const rootsWidth = Math.max(roots.length * (ROOT_W + ROOT_GAP) - ROOT_GAP, 0);
  const rootX = (columnsWidth - rootsWidth) / 2;
  roots.forEach((p, i) =>
    nodes.push({
      id: p.id,
      ref: p.id,
      type: "position",
      position: { x: rootX + i * (ROOT_W + ROOT_GAP), y: 0 },
      width: ROOT_W,
      height: CARD_H,
    }),
  );

  const top = roots.length ? CARD_H + ROW_GAP : 0;
  const rooted = new Set(roots.map((p) => p.id));
  departments.forEach((d, col) => {
    const deptId = `d:${d.id}`;
    const members = positions.filter((p) => p.department_id === d.id && !rooted.has(p.id));
    const children: LaidNode[] = [];
    let y = DEPT_HEAD;
    const inner = COL_W - 2 * PAD;

    for (const p of ordered(members.filter((m) => !m.team_id))) {
      children.push(card(p, deptId, PAD, y, inner));
      y += CARD_H + GAP;
    }
    for (const t of data.teams.filter((t) => t.department_id === d.id).sort(byName)) {
      const teamId = `t:${t.id}`;
      const list = ordered(members.filter((m) => m.team_id === t.id));
      const height = list.length
        ? TEAM_HEAD + list.length * (CARD_H + GAP) - GAP + TEAM_PAD
        : TEAM_HEAD + EMPTY_H;
      children.push({
        id: teamId,
        ref: t.id,
        type: "team",
        parentId: deptId,
        position: { x: PAD, y },
        width: inner,
        height,
      });
      list.forEach((p, i) =>
        children.push(
          card(p, teamId, TEAM_PAD, TEAM_HEAD + i * (CARD_H + GAP), inner - 2 * TEAM_PAD),
        ),
      );
      y += height + GAP;
    }

    nodes.push({
      id: deptId,
      ref: d.id,
      type: "department",
      position: { x: col * (COL_W + COL_GAP), y: top },
      width: COL_W,
      height: Math.max(y - GAP + PAD, DEPT_HEAD + EMPTY_H),
    });
    // React Flow needs a parent before its children.
    nodes.push(...children);
  });

  const edges: LaidEdge[] = positions
    .filter((p) => !isRoot(p))
    .map((p) => {
      const manager = byId.get(p.parent_position_id!)!;
      return {
        id: `${manager.id}->${p.id}`,
        source: manager.id,
        target: p.id,
        rail: !rooted.has(manager.id) && manager.department_id === p.department_id,
      };
    });

  return { nodes, edges };
}

const TREE_W = 256;
export const TREE_H = 88;
const TREE_X = 52;
const TREE_Y = 16;

/**
 * Departments under each other, left to right: the company first, then each department level with its
 * first one below. Many departments side by side stay readable this way, the page scrolls down.
 */
export function layoutDepartments(data: OrgData, organizationId: string) {
  const departments = data.departments
    .filter((d) => d.organization_id === organizationId)
    .sort(byName);
  const known = new Set(departments.map((d) => d.id));
  const nodes = [{ id: organizationId, x: 0, y: 0, width: TREE_W, height: TREE_H }];
  const edges: { id: string; source: string; target: string }[] = [];
  const placed = new Set<string>();
  let row = 0;
  const place = (d: (typeof departments)[number], parent: string, level: number) => {
    if (placed.has(d.id)) return;
    placed.add(d.id);
    nodes.push({
      id: d.id,
      x: level * (TREE_W + TREE_X),
      y: row * (TREE_H + TREE_Y),
      width: TREE_W,
      height: TREE_H,
    });
    edges.push({ id: `${parent}->${d.id}`, source: parent, target: d.id });
    const start = row;
    for (const c of departments) if (c.parent_department_id === d.id) place(c, d.id, level + 1);
    if (row === start) row += 1;
  };
  for (const d of departments)
    if (!d.parent_department_id || !known.has(d.parent_department_id)) place(d, organizationId, 1);
  // What is left sits in a cycle the database should never hold; it still has to be seen.
  for (const d of departments) place(d, organizationId, 1);
  return { nodes, edges };
}

function card(p: Position, parentId: string, x: number, y: number, width: number): LaidNode {
  return {
    id: p.id,
    ref: p.id,
    type: "position",
    parentId,
    position: { x, y },
    width,
    height: CARD_H,
  };
}

/** Short code for a location badge: "İstanbul Merkez" → "İST". */
export function locationCode(name: string) {
  return name.trim().split(/\s+/)[0]!.slice(0, 3).toLocaleUpperCase("tr-TR");
}

/** Staffing line of a position: people holding it when known, and the planned number. */
export function staffing(headcount: number | null, filled: number | null) {
  if (filled === null) return { text: headcount ? `${headcount} kişilik` : "", over: false };
  return {
    text: headcount ? `${filled} / ${headcount} kişi` : filled ? `${filled} kişi` : "Kimse yok",
    over: headcount !== null && filled > headcount,
  };
}
