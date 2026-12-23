import type { OrgData, OrgPerson, Position } from "./organization";

/** People holding a position, by name. */
export const holders = (data: OrgData, positionId: string): OrgPerson[] =>
  data.people.filter((p) => p.position_id === positionId);

/** Everything that reports to a position, directly or not. */
export function positionsBelow(positions: Position[], id: string): Set<string> {
  const below = new Set<string>();
  const queue = [id];
  for (let at = queue.pop(); at; at = queue.pop())
    for (const p of positions)
      if (p.parent_position_id === at && !below.has(p.id) && p.id !== id) {
        below.add(p.id);
        queue.push(p.id);
      }
  return below;
}

/** "Satış Müdürü (Selin Koç)": the position, and who it is today when one person holds it. */
export function managerLabel(data: OrgData, p: Position) {
  const people = holders(data, p.id);
  return people.length === 1 ? `${p.name} (${people[0]!.name})` : p.name;
}

/** Positions, people and open places of an organization. */
export function orgFigures(data: OrgData, organizationId: string) {
  const departments = data.departments.filter((d) => d.organization_id === organizationId);
  const ids = new Set(departments.map((d) => d.id));
  const positions = data.positions.filter((p) => ids.has(p.department_id));
  const count = (p: Position) => data.filled?.[p.id] ?? 0;
  return {
    departments: departments.length,
    teams: data.teams.filter((t) => ids.has(t.department_id)).length,
    positions: positions.length,
    people: positions.reduce((n, p) => n + count(p), 0),
    open: positions.reduce((n, p) => n + Math.max((p.headcount ?? 0) - count(p), 0), 0),
  };
}

export interface OrgIssue {
  kind: "head" | "manager" | "over" | "empty";
  /** Department id for head and empty, position id otherwise. */
  id: string;
  title: string;
  detail: string;
}

/** What is still missing in the structure, each fixable with one choice. */
export function orgIssues(data: OrgData, organizationId: string): OrgIssue[] {
  const departments = data.departments.filter((d) => d.organization_id === organizationId);
  const deptName = new Map(departments.map((d) => [d.id, d.name]));
  const positions = data.positions.filter((p) => deptName.has(p.department_id));

  // One position is rightly at the top: the one most others report to. Any other was probably forgotten.
  const tops = positions
    .filter((p) => !p.parent_position_id)
    .map((p) => ({ p, below: positionsBelow(data.positions, p.id).size }))
    .sort((a, b) => b.below - a.below)
    .slice(1);
  return [
    ...tops.map(({ p }): OrgIssue => ({
      kind: "manager",
      id: p.id,
      title: `${p.name}: kime bağlı olduğu seçilmemiş`,
      detail: `${deptName.get(p.department_id)}. Bu görevdeki kişinin yöneticisi belli değil.`,
    })),
    // Without the staff list the head cannot be picked either.
    ...(data.filled
      ? departments
          .filter((d) => !d.manager_employee_id)
          .map((d): OrgIssue => ({
            kind: "head",
            id: d.id,
            title: `${d.name}: departman müdürü seçilmemiş`,
            detail: "Departman müdürünün onayladığı talepler bu kişiye gider.",
          }))
      : []),
    ...departments
      .filter((d) => !positions.some((p) => p.department_id === d.id))
      .map((d): OrgIssue => ({
        kind: "empty",
        id: d.id,
        title: `${d.name}: henüz pozisyon yok`,
        detail: "Personel eklerken bu departmanda seçilecek bir görev olmalı.",
      })),
    ...positions
      .filter((p) => p.headcount !== null && (data.filled?.[p.id] ?? 0) > p.headcount)
      .map((p): OrgIssue => ({
        kind: "over",
        id: p.id,
        title: `${p.name}: planlanandan fazla kişi var`,
        detail: `${p.headcount} kişi planlandı, ${data.filled![p.id]} kişi çalışıyor.`,
      })),
  ];
}
