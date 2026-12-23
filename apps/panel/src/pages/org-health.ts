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

/** How many answers a complete structure has; the missing ones are orgIssues. */
export function orgChecks(data: OrgData, organizationId: string) {
  const ids = new Set(
    data.departments.filter((d) => d.organization_id === organizationId).map((d) => d.id),
  );
  const positions = data.positions.filter((p) => ids.has(p.department_id));
  return (
    ids.size * (data.people.length ? 2 : 1) +
    positions.length +
    positions.filter((p) => p.headcount !== null).length
  );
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
      title: `${p.name} kime bağlı?`,
      detail: `${deptName.get(p.department_id)} departmanında. Seçtiğiniz görevdeki kişi onun yöneticisi olur.`,
    })),
    // Without people there is nobody to pick yet.
    ...(data.people.length
      ? departments
          .filter((d) => !d.manager_employee_id)
          .map((d): OrgIssue => ({
            kind: "head",
            id: d.id,
            title: `${d.name} departmanının müdürü kim?`,
            detail: "Departman müdürünün onaylayacağı talepler bu kişiye gider.",
          }))
      : []),
    ...departments
      .filter((d) => !positions.some((p) => p.department_id === d.id))
      .map((d): OrgIssue => ({
        kind: "empty",
        id: d.id,
        title: `${d.name} departmanında hangi görevler var?`,
        detail:
          "Henüz pozisyon yok. Bu departmana personel ekleyebilmek için en az bir pozisyon gerekir.",
      })),
    ...positions
      .filter((p) => p.headcount !== null && (data.filled?.[p.id] ?? 0) > p.headcount)
      .map((p): OrgIssue => ({
        kind: "over",
        id: p.id,
        title: `${p.name} görevinde kaç kişi olmalı?`,
        detail: `${p.headcount} kişi planlandı, ${data.filled![p.id]} kişi çalışıyor.`,
      })),
  ];
}
