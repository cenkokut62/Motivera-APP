import { t } from "@motivera/ui/i18n";
import type { OrgData, OrgPerson, Position } from "./organization";

/** People holding a position, by name. */
export const holders = (data: OrgData, positionId: string): OrgPerson[] =>
  data.people.filter((p) => p.position_id === positionId);

function allBelow<T extends { id: string }>(
  list: T[],
  parentOf: (x: T) => string | null | undefined,
  id: string,
): Set<string> {
  const below = new Set<string>();
  const queue = [id];
  for (let at = queue.pop(); at; at = queue.pop())
    for (const x of list)
      if (parentOf(x) === at && !below.has(x.id) && x.id !== id) {
        below.add(x.id);
        queue.push(x.id);
      }
  return below;
}

/** Everything that reports to a position, directly or not. */
export const positionsBelow = (positions: Position[], id: string) =>
  allBelow(positions, (p) => p.parent_position_id, id);

/** Every department under a department, at any depth. */
export const departmentsBelow = (departments: OrgData["departments"], id: string) =>
  allBelow(departments, (d) => d.parent_department_id, id);

/** "Satış Müdürü (Selin Koç)": the position, and who it is today when one person holds it. */
export function managerLabel(data: OrgData, p: Position) {
  const people = holders(data, p.id);
  return people.length === 1 ? `${p.name} (${people[0]!.name})` : p.name;
}

/** Who a position can report to: anyone but itself and those below it. Another company's name is added. */
export function managerOptions(data: OrgData, organizationId: string, id?: string) {
  const below = id ? positionsBelow(data.positions, id) : new Set<string>();
  const department = new Map(data.departments.map((d) => [d.id, d]));
  const company = new Map(data.organizations.map((o) => [o.id, o.name]));
  return data.positions
    .filter((p) => p.id !== id && !below.has(p.id))
    .map((p): [string, string] => {
      const at = department.get(p.department_id)?.organization_id ?? "";
      const label = managerLabel(data, p);
      return [p.id, at === organizationId ? label : `${label}, ${company.get(at) ?? ""}`];
    });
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
      title: t("{name} kime bağlı?", { name: p.name }),
      detail: t("{department} departmanında. Seçtiğiniz görevdeki kişi onun yöneticisi olur.", {
        department: deptName.get(p.department_id) ?? "",
      }),
    })),
    // Without people there is nobody to pick yet.
    ...(data.people.length
      ? departments
          .filter((d) => !d.manager_employee_id)
          .map((d): OrgIssue => ({
            kind: "head",
            id: d.id,
            title: t("{name} departmanının müdürü kim?", { name: d.name }),
            detail: t("Departman müdürünün onaylayacağı talepler bu kişiye gider."),
          }))
      : []),
    ...departments
      .filter((d) => !positions.some((p) => p.department_id === d.id))
      .map((d): OrgIssue => ({
        kind: "empty",
        id: d.id,
        title: t("{name} departmanında hangi görevler var?", { name: d.name }),
        detail: t(
          "Henüz pozisyon yok. Bu departmana personel ekleyebilmek için en az bir pozisyon gerekir.",
        ),
      })),
    ...positions
      .filter((p) => p.headcount !== null && (data.filled?.[p.id] ?? 0) > p.headcount)
      .map((p): OrgIssue => ({
        kind: "over",
        id: p.id,
        title: t("{name} görevinde kaç kişi olmalı?", { name: p.name }),
        detail: t("{headcount} kişi planlandı, {x} kişi çalışıyor.", {
          headcount: p.headcount ?? "",
          x: data.filled![p.id] ?? "",
        }),
      })),
  ];
}

/**
 * Who a new position of a department probably reports to: its manager's position, else its only top position,
 * the same for the departments above, else the company's only top position. Two candidates: no guess.
 * Only used for new positions; existing reporting lines are never changed.
 */
export function leadPosition(data: OrgData, departmentId: string): Position | undefined {
  const byId = new Map(data.positions.map((p) => [p.id, p]));
  const topsOf = (ids: Set<string>) =>
    data.positions.filter(
      (p) =>
        ids.has(p.department_id) &&
        !(p.parent_position_id && ids.has(byId.get(p.parent_position_id)?.department_id ?? "")),
    );
  const seen = new Set<string>();
  let d = data.departments.find((x) => x.id === departmentId);
  const company = d?.organization_id;
  while (d && !seen.has(d.id)) {
    seen.add(d.id);
    const head = data.people.find((p) => p.id === d!.manager_employee_id);
    const lead = head && byId.get(head.position_id);
    if (lead) return lead;
    const tops = topsOf(new Set([d.id]));
    if (tops.length === 1) return tops[0];
    if (tops.length > 1) return undefined;
    const above: string | null | undefined = d.parent_department_id;
    d = data.departments.find((x) => x.id === above);
  }
  const all = topsOf(
    new Set(data.departments.filter((x) => x.organization_id === company).map((x) => x.id)),
  );
  return all.length === 1 ? all[0] : undefined;
}

/** The positions above one, nearest first. */
export function positionsAbove(positions: Position[], id: string): Set<string> {
  const above = new Set<string>();
  let at = positions.find((p) => p.id === id)?.parent_position_id;
  while (at && !above.has(at)) {
    above.add(at);
    at = positions.find((p) => p.id === at)?.parent_position_id;
  }
  return above;
}
