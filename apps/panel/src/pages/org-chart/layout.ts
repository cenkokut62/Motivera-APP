import { t } from "@motivera/ui/i18n";
import { leadPosition } from "../org-health";
import type { OrgData } from "../organization";

type Position = OrgData["positions"][number];

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "tr");

// Sizes in flow units (px at 100 %).
export const TREE_W = 288;
export const HEAD_H = 72;
export const ROW_H = 44;
export const MORE_H = 32;
export const FOOT_H = 8;
/** Roles listed on a card; the rest are counted and open from the department. */
export const MAX_ROWS = 6;
const TREE_X = 52;
const TREE_Y = 16;

export interface RoleRow {
  position: Position;
  /** How far under the department's own top role, for the indent. */
  depth: number;
  /** Who it reports to, only when the tree does not already say so; null = to nobody. */
  reportsTo?: string | null;
  team?: string;
}

/** The roles of one department: the manager's first, then each with the ones under it. */
export function departmentRows(data: OrgData, departmentId: string): RoleRow[] {
  const all = new Map(data.positions.map((p) => [p.id, p]));
  const departments = new Map(data.departments.map((d) => [d.id, d]));
  // Where the tree says the department's own top roles report: the lead of the department above.
  const parent = departments.get(departmentId)?.parent_department_id;
  const lead = parent ? leadPosition(data, parent) : undefined;
  const own = data.positions.filter((p) => p.department_id === departmentId).sort(byName);
  const inside = new Set(own.map((p) => p.id));
  const head = data.people.find((p) => p.id === departments.get(departmentId)?.manager_employee_id);
  const tops = own
    .filter((p) => !inside.has(p.parent_position_id ?? ""))
    .sort((a, b) => Number(b.id === head?.position_id) - Number(a.id === head?.position_id));
  const rows: RoleRow[] = [];
  const seen = new Set<string>();
  const add = (p: Position, depth: number) => {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    const boss = all.get(p.parent_position_id ?? "");
    rows.push({
      position: p,
      depth,
      team: data.teams.find((t) => t.id === p.team_id)?.name,
      // Approvals follow this line, not the tree: say it when it leads somewhere else or nowhere.
      // Indented rows already sit under their boss.
      reportsTo: depth ? undefined : boss ? (boss === lead ? undefined : boss.name) : lead && null,
    });
    for (const c of own) if (c.parent_position_id === p.id) add(c, depth + 1);
  };
  for (const p of tops) add(p, 0);
  // What is left reports in a circle the database should never hold; it still has to be seen.
  for (const p of own) add(p, 0);
  return rows;
}

export function cardHeight(roles: number) {
  return (
    HEAD_H +
    Math.max(Math.min(roles, MAX_ROWS), 1) * ROW_H +
    (roles > MAX_ROWS ? MORE_H : 0) +
    FOOT_H
  );
}

/**
 * Departments under each other, left to right: the company first, then each department level with its
 * first one below. Many departments side by side stay readable this way, the page scrolls down.
 */
export function layoutDepartments(data: OrgData, organizationId: string) {
  const departments = data.departments
    .filter((d) => d.organization_id === organizationId)
    .sort(byName);
  const known = new Set(departments.map((d) => d.id));
  const nodes = [{ id: organizationId, x: 0, y: 0, width: TREE_W, height: HEAD_H }];
  const edges: { id: string; source: string; target: string }[] = [];
  const placed = new Set<string>();
  /** The first free line under what has been placed. */
  let next = 0;
  const place = (d: (typeof departments)[number], parent: string, level: number) => {
    if (placed.has(d.id)) return;
    placed.add(d.id);
    const y = next;
    const height = cardHeight(data.positions.filter((p) => p.department_id === d.id).length);
    nodes.push({ id: d.id, x: level * (TREE_W + TREE_X), y, width: TREE_W, height });
    edges.push({ id: `${parent}->${d.id}`, source: parent, target: d.id });
    for (const c of departments) if (c.parent_department_id === d.id) place(c, d.id, level + 1);
    next = Math.max(next, y + height + TREE_Y);
  };
  for (const d of departments)
    if (!d.parent_department_id || !known.has(d.parent_department_id)) place(d, organizationId, 1);
  // What is left sits in a cycle the database should never hold; it still has to be seen.
  for (const d of departments) place(d, organizationId, 1);
  return { nodes, edges };
}

/** Short code for a location badge: "İstanbul Merkez" → "İST". */
export function locationCode(name: string) {
  return name.trim().split(/\s+/)[0]!.slice(0, 3).toLocaleUpperCase("tr-TR");
}

/** Staffing line of a position: people holding it when known, and the planned number. */
export function staffing(headcount: number | null, filled: number | null) {
  if (filled === null)
    return { text: headcount ? t("{count} kişilik", { count: headcount }) : "", over: false };
  return {
    text: headcount
      ? t("{filled} / {headcount} kişi", { filled, headcount })
      : filled
        ? t("{count} kişi", { count: filled })
        : t("Kimse yok"),
    over: headcount !== null && filled > headcount,
  };
}
