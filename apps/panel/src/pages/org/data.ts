import { t } from "@motivera/ui/i18n";
import type { OrgData } from "../organization";
import { KIND, type Kind, type Seat, type State, type Unit, above, positionOf } from "./model";

/** The database rows of one organization as the screen's model. */
export function toState(data: OrgData, orgId: string): State {
  const org = data.organizations.find((o) => o.id === orgId);
  const rows = data.departments.filter((d) => d.organization_id === orgId);
  const own = new Set(rows.map((d) => d.id));
  const positions = new Map(data.positions.map((p) => [p.id, p]));
  const units: Unit[] = rows.map((d) => {
    const kind: Kind = d.kind ?? "department";
    const links = (data.services ?? []).filter((x) => x.department_id === d.id);
    const contacts = Object.fromEntries(
      links.flatMap((x) => (x.contact_employee_id ? [[x.project_id, x.contact_employee_id]] : [])),
    );
    return {
      id: d.id,
      org: orgId,
      kind,
      name: d.name,
      parent: d.parent_department_id ?? null,
      title: d.manager_title ?? org?.ladder?.[kind] ?? KIND[kind].title(d.name),
      head: d.manager_employee_id ?? null,
      budget: data.budgets?.find((b) => b.department_id === d.id)?.amount,
      serves: d.serves_all ? "all" : links.length ? links.map((x) => x.project_id) : undefined,
      ...(Object.keys(contacts).length ? { contacts } : {}),
    };
  });
  const inOrg = data.positions.filter((p) => own.has(p.department_id));
  return {
    org: orgId,
    companies: data.organizations.map((o) => ({
      id: o.id,
      name: o.name,
      headApproval: !!o.head_approval,
    })),
    units,
    roles: inOrg
      .filter((p) => !p.seat)
      .map((p) => ({
        id: p.id,
        unit: p.department_id,
        name: p.name,
        headcount: p.headcount,
        location: p.location_id,
        parent: p.parent_position_id,
        team: p.team_id,
      })),
    seats: inOrg.flatMap((p) =>
      p.seat
        ? [
            {
              id: p.id,
              unit: p.department_id,
              kind: p.seat,
              name: p.name,
              parent: p.parent_position_id,
              team: p.team_id,
            },
          ]
        : [],
    ),
    people: data.people.map((p) => {
      const at = positions.get(p.position_id);
      const here = !!at && own.has(at.department_id);
      return {
        id: p.id,
        name: p.name,
        unit: here ? at.department_id : null,
        role: here && !at.seat ? at.id : null,
        position: p.position_id ?? null,
        location: p.location_id ?? null,
        status: p.status === "on_leave" ? "on_leave" : "active",
        direct: p.manager_employee_id ?? undefined,
        deputy: p.deputy_employee_id ?? undefined,
      };
    }),
    locations: data.locations.map((l) => ({ id: l.id, org: l.organization_id, name: l.name })),
    ladder: org?.ladder,
    limit: org?.report_limit,
  };
}

/** "Proje A / Marmara": regions and teams repeat their names under different parents. */
export function unitPath(departments: OrgData["departments"], id: string | undefined): string {
  const names: string[] = [];
  // Bounded, so a broken parent loop cannot hang the page.
  for (let d = departments.find((x) => x.id === id); d && names.length < 20;) {
    names.unshift(d.name);
    const up: string | null | undefined = d.parent_department_id;
    d = departments.find((x) => x.id === up);
  }
  return names.join(" / ");
}

const depth = (s: State, id: string) => above(s, id).length;
const byKey = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
const pairs = (s: State) =>
  new Map(
    s.units.flatMap((u) => {
      const projects =
        u.serves === "all" ? Object.keys(u.contacts ?? {}) : (u.serves ?? ([] as string[]));
      return projects
        .filter((p) => s.units.some((x) => x.id === p))
        .map(
          (p) =>
            [`${u.id}:${p}`, { unit: u.id, project: p, contact: u.contacts?.[p] || null }] as const,
        );
    }),
  );

/** Every head, and everybody placed without a job title, needs a position row. */
function seated(base: State, next: State): State {
  const units = byKey(next.units);
  // Seats are kept once made: only a deleted unit takes its own with it.
  const seats: Seat[] = [...byKey([...base.seats, ...next.seats]).values()]
    .filter((x) => units.has(x.unit))
    .map((x) => (x.kind === "head" ? { ...x, name: units.get(x.unit)!.title } : x));
  for (const p of next.people) {
    if (!p.unit || p.role) continue;
    const kind = units.get(p.unit)?.head === p.id ? "head" : "unassigned";
    if (seats.some((x) => x.unit === p.unit && x.kind === kind)) continue;
    const name = kind === "head" ? units.get(p.unit)!.title : "Görevi seçilmemiş"; /* i18n-stored */
    seats.push({ id: crypto.randomUUID(), unit: p.unit, kind, name, parent: null });
  }
  return { ...next, seats };
}

type Row = Record<string, unknown>;

/** What must be written to turn `base` (the database) into `next`, and `next` as it will then be. */
export function diff(
  base: State,
  wanted: State,
): { changes: Record<string, unknown[]>; state: State } {
  const next = seated(base, wanted);
  const c: Record<string, unknown[]> = {};
  const push = (key: string, row: unknown) => (c[key] ??= []).push(row);

  for (const o of next.companies) {
    const old = base.companies.find((x) => x.id === o.id);
    if (old && old.headApproval !== o.headApproval)
      push("orgs", { id: o.id, head_approval: o.headApproval });
  }
  // The database hands keys back in its own order.
  const ladder = (s: State) => JSON.stringify(Object.entries(s.ladder ?? {}).sort());
  if (ladder(base) !== ladder(next)) push("orgs", { id: next.org, ladder: next.ladder ?? {} });
  if (base.limit !== next.limit) push("orgs", { id: next.org, report_limit: next.limit ?? 8 });

  const oldPlaces = byKey(base.locations);
  for (const l of next.locations) {
    const old = oldPlaces.get(l.id);
    if (!old) push("locations", { id: l.id, organization_id: l.org, name: l.name });
    else if (old.name !== l.name) push("set_locations", { id: l.id, name: l.name });
  }
  for (const l of base.locations)
    if (!next.locations.some((x) => x.id === l.id)) push("del_locations", l.id);

  const oldUnits = byKey(base.units);
  // Top of the new tree first: a parent exists before its child and no move forms a loop.
  for (const u of [...next.units].sort((a, b) => depth(next, a.id) - depth(next, b.id))) {
    const old = oldUnits.get(u.id);
    const serves_all = u.serves === "all";
    if (!old)
      push("add_units", {
        id: u.id,
        organization_id: u.org,
        parent: u.parent,
        kind: u.kind,
        name: u.name,
        title: u.title,
        serves_all,
      });
    else {
      const set: Row = {};
      if (old.name !== u.name) set.name = u.name;
      if (old.parent !== u.parent) Object.assign(set, { parent: u.parent, old_parent: old.parent });
      if (old.title !== u.title) set.title = u.title;
      if ((old.serves === "all") !== serves_all) set.serves_all = serves_all;
      if (Object.keys(set).length) push("set_units", { id: u.id, ...set });
    }
    if ((old?.head ?? null) !== u.head)
      push("heads", { id: u.id, head: u.head, old_head: old?.head ?? null });
    if (old?.budget !== u.budget) push("budgets", { unit: u.id, amount: u.budget ?? null });
  }
  const kept = byKey(next.units);
  for (const u of [...base.units].sort((a, b) => depth(base, b.id) - depth(base, a.id)))
    if (!kept.has(u.id)) push("del_units", u.id);

  const before = byKey([
    ...base.roles.map((r) => ({ ...r, seat: null as string | null })),
    ...base.seats.map((x) => ({ ...x, seat: x.kind, headcount: null, location: null })),
  ]);
  const after = byKey([
    ...next.roles.map((r) => ({ ...r, seat: null as string | null })),
    ...next.seats.map((x) => ({ ...x, seat: x.kind, headcount: null, location: null })),
  ]);
  for (const r of after.values()) {
    const old = before.get(r.id);
    if (!old)
      push("add_roles", {
        id: r.id,
        unit: r.unit,
        name: r.name,
        headcount: r.headcount,
        location_id: r.location,
        seat: r.seat,
        parent: r.parent,
        team_id: r.team ?? null,
      });
    else {
      const set: Row = {};
      if (old.name !== r.name) set.name = r.name;
      if (old.headcount !== r.headcount) set.headcount = r.headcount;
      if (old.location !== r.location) set.location_id = r.location;
      if (old.parent !== r.parent) set.parent = r.parent;
      if (Object.keys(set).length) push("set_roles", { id: r.id, ...set });
    }
  }
  for (const id of before.keys()) if (!after.has(id)) push("del_roles", id);

  const oldPeople = byKey(base.people);
  const people = next.people.map((p) => {
    const old = oldPeople.get(p.id);
    if (!old) return p;
    const set: Row = {};
    // Somebody outside this organization is left alone until they are placed here.
    let position = old.position;
    if (p.unit) position = positionOf(next, p);
    else if (old.unit)
      throw new Error(
        t("{name} bir birimde kalmalı. Önce başka bir birime taşıyın.", { name: p.name }),
      );
    if (position !== old.position)
      Object.assign(set, { position_id: position, old_position_id: old.position });
    if (old.direct !== p.direct) set.manager = p.direct ?? null;
    if (old.deputy !== p.deputy) set.deputy = p.deputy ?? null;
    if (old.location !== p.location) set.location_id = p.location;
    if (Object.keys(set).length) push("people", { id: p.id, ...set });
    return { ...p, position };
  });

  const had = pairs(base);
  const has = pairs(next);
  for (const [key, row] of had)
    if (!has.has(key)) push("del_services", { unit: row.unit, project: row.project });
  for (const [key, row] of has)
    if (!had.has(key) || had.get(key)!.contact !== row.contact) push("services", row);

  // The database empties a reporting line whose manager position is deleted: do the same here,
  // so that undo sees the difference and writes the line back.
  const cut = <T extends { parent: string | null }>(list: T[]) =>
    list.map((r) =>
      r.parent && !after.has(r.parent) && before.has(r.parent) ? { ...r, parent: null } : r,
    );

  return { changes: c, state: { ...next, people, roles: cut(next.roles), seats: cut(next.seats) } };
}
