import { t } from "@motivera/ui/i18n";

/** One building block. "executive" is a title; the others are places people work in. */
export type Kind = "executive" | "department" | "project" | "region" | "team";
export interface Unit {
  id: string;
  org: string;
  kind: Kind;
  name: string;
  parent: string | null;
  /** What the manager is called; the manager is never listed again as a role. */
  title: string;
  head: string | null;
  budget?: number;
  /** Shared departments only: every project, or the chosen ones. */
  serves?: "all" | string[];
  /** Who in a shared department looks after a given project. */
  contacts?: Record<string, string>;
}
/** A job title in a unit (a row of positions). */
export interface Role {
  id: string;
  unit: string;
  name: string;
  headcount: number | null;
  location: string | null;
  /** The position this one reports to; decides approvals only while head approval is off. */
  parent: string | null;
  /** Kept so that undo writes it back; the old team records are not edited here. */
  team?: string | null;
}
/** The position behind a head, or behind somebody placed without a job title. Never listed. */
export interface Seat {
  id: string;
  unit: string;
  kind: "head" | "unassigned";
  name: string;
  parent: string | null;
  /** Kept so that undo writes it back; the old team records are not edited here. */
  team?: string | null;
}
export interface Person {
  id: string;
  name: string;
  unit: string | null;
  role: string | null;
  /** The position the database holds now; kept to refuse stale writes. */
  position: string | null;
  location: string | null;
  status: "active" | "on_leave";
  /** Exception: somebody other than the unit's manager approves. */
  direct?: string;
  deputy?: string;
}
export interface Company {
  id: string;
  name: string;
  /** Unit heads count as managers. */
  headApproval: boolean;
}
export interface State {
  /** The organization on screen. */
  org: string;
  companies: Company[];
  units: Unit[];
  roles: Role[];
  seats: Seat[];
  people: Person[];
  locations: { id: string; org: string; name: string }[];
  /** What the firm calls the manager of each level; new units take it from here. */
  ladder?: Partial<Record<Kind, string>>;
  /** More direct reports than this and the manager is flagged. */
  limit?: number;
}

export const newId = (): string => crypto.randomUUID();

/** `label` is shown; `blank` and `title` are saved in the firm's records, so they stay Turkish. */
export const KIND: Record<Kind, { label: string; blank: string; title: (name: string) => string }> =
  {
    executive: { label: t("Üst yönetici"), blank: "Yeni üst yönetici", title: (n) => n }, // i18n-stored
    department: { label: t("Departman"), blank: "Yeni departman", title: (n) => `${n} Müdürü` }, // i18n-stored
    project: { label: t("Proje"), blank: "Yeni proje", title: () => "Proje Yöneticisi" }, // i18n-stored
    region: { label: t("Bölge"), blank: "Yeni bölge", title: () => "Bölge Müdürü" }, // i18n-stored
    team: { label: t("Ekip"), blank: "Yeni ekip", title: () => "Takım Lideri" }, // i18n-stored
  };
export const LADDER = ["project", "region", "team"] as const;
export const titleFor = (s: State, kind: Kind, name: string) =>
  s.ladder?.[kind] ?? KIND[kind].title(name);
export const role = (id: string, unit: string, name: string, headcount: number | null): Role => ({
  id,
  unit,
  name,
  headcount,
  location: null,
  parent: null,
});
export const unit = (
  id: string,
  org: string,
  kind: Kind,
  name: string,
  parent: string | null,
  head: string | null = null,
  extra: Partial<Unit> = {},
): Unit => ({ id, org, kind, name, parent, head, title: KIND[kind].title(name), ...extra });
export const nameOf = (s: State, id: string | null | undefined) =>
  s.people.find((p) => p.id === id)?.name ?? "";
export const byId = (s: State, id: string | null) => s.units.find((u) => u.id === id);
export const childrenOf = (s: State, id: string) => s.units.filter((u) => u.parent === id);
export const below = (s: State, id: string): string[] =>
  childrenOf(s, id).flatMap((u) => [u.id, ...below(s, u.id)]);
export const above = (s: State, id: string | null): Unit[] => {
  const out: Unit[] = [];
  for (let at = byId(s, byId(s, id)?.parent ?? null); at; at = byId(s, at.parent)) out.push(at);
  return out;
};
export const members = (s: State, id: string) => s.people.filter((p) => p.unit === id);
export const headcount = (s: State, id: string) =>
  [id, ...below(s, id)].flatMap((u) => members(s, u)).length;
/** A shared department looks after projects; a unit's chip says which. */
export const supports = (u: Unit, project: string) =>
  u.serves === "all" || !!u.serves?.includes(project);
/** "İstanbul Avrupa" exists under two projects: say which. */
export const fullName = (s: State, u: Unit) =>
  u.kind === "team" || u.kind === "region"
    ? [
        ...above(s, u.id)
          .filter((x) => x.kind !== "executive" && x.kind !== "department")
          .reverse(),
        u,
      ]
        .map((x) => x.name)
        .reduce((a, b) => (a ? `${a} / ${b}` : b), "") || u.name
    : u.name;

/** The same rule as the employee_managers view. */
export function managerOf(s: State, p: Person): Person | undefined {
  const find = (id: string | null | undefined) => s.people.find((x) => x.id === id);
  if (p.direct) return find(p.direct);
  const at = byId(s, p.unit);
  if (!at) return undefined;
  if (s.companies.find((c) => c.id === at.org)?.headApproval) {
    const path = [at, ...above(s, at.id)];
    // A head below a unit this person heads reports to them.
    const own = path.map((u) => u.head).lastIndexOf(p.id);
    return find(path.slice(own + 1).find((u) => u.head && u.head !== p.id)?.head);
  }
  const position = positionOf(s, p);
  const parent = [...s.roles, ...s.seats].find((r) => r.id === position)?.parent;
  const holders = parent ? s.people.filter((x) => positionOf(s, x) === parent) : [];
  return holders.length === 1 ? holders[0] : undefined;
}

/** The position row behind a person: their job title, else the unit's head or unassigned seat. */
export function positionOf(s: State, p: Person): string | null {
  if (p.role) return p.role;
  if (!p.unit) return null;
  const kind = byId(s, p.unit)?.head === p.id ? "head" : "unassigned";
  return s.seats.find((x) => x.unit === p.unit && x.kind === kind)?.id ?? null;
}

export function chainOf(s: State, p: Person) {
  const steps: { who: Person; note?: string }[] = [];
  const seen = new Set([p.id]);
  for (let at = managerOf(s, p); at && !seen.has(at.id); at = managerOf(s, at)) {
    seen.add(at.id);
    // Nobody approves their own request, not even as a deputy.
    const stand = s.people.find(
      (x) => x.id === at!.deputy && x.id !== p.id && x.status === "active",
    );
    if (at.status === "active") steps.push({ who: at });
    else if (stand)
      steps.push({ who: stand, note: t("{name} izinde, vekili onaylar", { name: at.name }) });
  }
  return steps;
}

/** Appointing also moves the person there, unless they already manage another unit. */
export function appoint(s: State, id: string, who: string | null): State {
  const manages = s.units.some((u) => u.id !== id && u.head === who);
  return {
    ...s,
    units: s.units.map((u) => (u.id === id ? { ...u, head: who } : u)),
    people: s.people.map((p) => (p.id === who && !manages ? { ...p, unit: id, role: null } : p)),
  };
}

/** A title that was never edited follows the name; an executive's title is its name. */
export function rename(s: State, id: string, name: string): State {
  return {
    ...s,
    units: s.units.map((u) =>
      u.id !== id
        ? u
        : {
            ...u,
            name,
            title:
              u.kind === "executive" || u.title === titleFor(s, u.kind, u.name)
                ? titleFor(s, u.kind, name)
                : u.title,
          },
    ),
  };
}

/** Removing never loses anybody: people and the units below move one level up. */
export function removeUnit(s: State, id: string): State {
  const gone = byId(s, id)!;
  return {
    ...s,
    units: s.units
      .filter((u) => u.id !== id)
      .map((u) => ({
        ...u,
        parent: u.parent === id ? gone.parent : u.parent,
        serves: Array.isArray(u.serves) ? u.serves.filter((x) => x !== id) : u.serves,
      })),
    roles: s.roles.filter((r) => r.unit !== id),
    people: s.people.map((p) => (p.unit === id ? { ...p, unit: gone.parent, role: null } : p)),
  };
}

export const rank = (title: string) =>
  /Başkan|Sahibi/.test(title) ? 0 : /Yardımcı/.test(title) ? 2 : 1;

/** The tree comes out the same whatever order the titles are picked in. */
export function addTop(s: State, org: string, title: string): State {
  if (s.units.some((u) => u.org === org && u.kind === "executive" && u.name === title)) return s;
  const anchor = byId(s, anchorOf(s, org));
  const u = unit(newId(), org, "executive", title, rank(title) === 0 ? null : (anchor?.id ?? null));
  const units = s.units.map((x) => {
    if (x.org !== org) return x;
    // A chair goes above everybody; a general manager takes the departments from the chair.
    if (rank(title) === 0 && !x.parent) return { ...x, parent: u.id };
    if (
      rank(title) === 1 &&
      anchor &&
      rank(anchor.name) === 0 &&
      x.parent === anchor.id &&
      rank(x.name) !== 0
    )
      return { ...x, parent: u.id };
    return x;
  });
  return { ...s, units: [...units, u] };
}

/** Moving somebody also ends the units they managed elsewhere. */
export function seatIn(s: State, who: string, at: string, r: string | null): State {
  return {
    ...s,
    units: s.units.map((u) => (u.head === who && u.id !== at ? { ...u, head: null } : u)),
    people: s.people.map((p) => (p.id === who ? { ...p, unit: at, role: r } : p)),
  };
}

/** "Yeni ekip", then "Yeni ekip 2": two units under one parent cannot share a name. */
export function freeName(s: State, org: string, parent: string | null, base: string) {
  const taken = new Set(
    s.units.filter((u) => u.org === org && u.parent === parent).map((u) => u.name),
  );
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

/** Same name under another parent is another unit. */
export function addUnit(
  s: State,
  org: string,
  kind: Kind,
  name: string,
  parent: string | null,
): [State, string] {
  const old = s.units.find((u) => u.org === org && u.parent === parent && u.name === name);
  if (old) return [s, old.id];
  const u = unit(newId(), org, kind, name, parent, null, { title: titleFor(s, kind, name) });
  return [{ ...s, units: [...s.units, u] }, u.id];
}

/** "Marmara 3, Ege 2": regions with that many teams, every seat empty. */
export function quickBuild(s: State, org: string, project: string, line: string): State {
  let next = s;
  for (const part of line.split(",")) {
    const [, name, count] = part.trim().match(/^(.*?)\s*(\d*)$/) ?? [];
    if (!name) continue;
    const [withRegion, region] = addUnit(next, org, "region", name, project);
    next = withRegion;
    for (let i = 1; i <= Math.min(Number(count), 20); i++) {
      const [withTeam, team] = addUnit(next, org, "team", `Ekip ${i}` /* i18n-stored */, region);
      next = withTeam.roles.some((r) => r.unit === team)
        ? withTeam
        : {
            ...withTeam,
            roles: [
              ...withTeam.roles,
              role(newId(), team, "Saha Satış Temsilcisi" /* i18n-stored */, null),
            ],
          };
    }
  }
  return next;
}

/** The lowest executive: new departments hang here. */
export function anchorOf(s: State, org: string): string | null {
  let at = s.units.find((u) => u.org === org && u.kind === "executive" && !u.parent);
  while (at) {
    // A deputy never becomes the default place for departments.
    const next = childrenOf(s, at.id).find((u) => u.kind === "executive" && rank(u.name) !== 2);
    if (!next) break;
    at = next;
  }
  return at?.id ?? null;
}

export function copyUnit(s: State, id: string, parent: string | null, name?: string): State {
  const source = byId(s, id)!;
  const u: Unit = { ...source, id: newId(), parent, name: name ?? source.name, head: null };
  let next: State = {
    ...s,
    units: [...s.units, u],
    roles: [
      ...s.roles,
      ...s.roles
        .filter((r) => r.unit === id)
        // A copy starts with its own reporting lines: none.
        .map((r) => ({ ...r, id: newId(), unit: u.id, parent: null, team: null })),
    ],
  };
  for (const child of childrenOf(s, id)) next = copyUnit(next, child.id, u.id);
  return next;
}

/** The manager is a seat too, filled or not: card, panel and staffing count the same way. */
export function staff(s: State, u: Unit) {
  const others = members(s, u.id).filter((p) => p.id !== u.head);
  const roles = s.roles.filter((r) => r.unit === u.id);
  const seat = u.kind === "executive" ? 0 : 1;
  return {
    filled: others.length + (u.head ? seat : 0),
    plan: roles.reduce((n, r) => n + (r.headcount ?? 0), seat),
    open: roles.reduce(
      (n, r) => n + Math.max((r.headcount ?? 0) - others.filter((p) => p.role === r.id).length, 0),
      u.head ? 0 : seat,
    ),
  };
}

/** A branch added up; somebody who manages two units is one person. */
export function total(s: State, ids: string[]) {
  const units = s.units.filter((u) => ids.includes(u.id) && u.kind !== "executive");
  const people = new Set(units.flatMap((u) => [u.head, ...members(s, u.id).map((p) => p.id)]));
  people.delete(null);
  const all = units.map((u) => staff(s, u));
  return {
    filled: people.size,
    plan: all.reduce((n, x) => n + x.plan, 0),
    open: all.reduce((n, x) => n + x.open, 0),
  };
}

export interface Todo {
  key: string;
  unit: string | null;
  text: string;
}
export function todos(s: State, org: string): Todo[] {
  const units = s.units.filter((u) => u.org === org);
  const out: Todo[] = [];
  if (units.length && s.people.length <= 1)
    out.push({
      key: "people",
      unit: null,
      text: t("Sırada personel eklemek var; yöneticileri onlardan seçersiniz."),
    });
  for (const u of units) {
    if (!u.head)
      out.push({
        key: `h${u.id}`,
        unit: u.id,
        text:
          u.kind === "executive"
            ? t("{title} kim?", { title: u.title })
            : t("{unit} için {title} kim?", { unit: fullName(s, u), title: u.title }),
      });
    for (const r of s.roles.filter((x) => x.unit === u.id)) {
      const n = members(s, u.id).filter((p) => p.role === r.id).length;
      if (r.headcount && n > r.headcount)
        out.push({
          key: r.id,
          unit: u.id,
          text: t("{unit}: {role} görevinde {n} kişi, planlanan {plan}.", {
            unit: fullName(s, u),
            role: r.name,
            n,
            plan: r.headcount,
          }),
        });
    }
  }
  return out;
}
