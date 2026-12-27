import { t, turkishOf } from "@motivera/ui/i18n";
import type { CellValue } from "./employee-import";
import type { OrgData } from "./organization";

/** Template columns, in order. Each row adds what it names; what already exists is matched by name. */
export const ORG_COLUMNS = {
  organization: t("Organizasyon"),
  department: t("Departman"),
  above: t("Üst departman"),
  team: t("Ekip"),
  location: t("Lokasyon"),
  position: t("Pozisyon"),
  parent: t("Bağlı olduğu pozisyon"),
  headcount: t("Kadro"),
} as const;
type Col = keyof typeof ORG_COLUMNS;

/** An existing record, or one this plan creates (by its key). */
export type Ref = { id: string } | { new: string };
export interface OrgPlan {
  organizations: { key: string; name: string }[];
  locations: { key: string; organization: Ref; name: string }[];
  departments: { key: string; organization: Ref; name: string; parent: Ref | null }[];
  teams: { key: string; department: Ref; name: string }[];
  positions: {
    key: string;
    department: Ref;
    team: Ref | null;
    location: Ref | null;
    parent: Ref | null;
    name: string;
    headcount: number | null;
  }[];
}
export interface OrgRow {
  line: number;
  label: string;
  errors: string[];
}
export interface ParsedOrg {
  rows: OrgRow[];
  plan: OrgPlan;
  missing: string[];
  unknown: string[];
}

const norm = (s: string) => s.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
const text = (c: CellValue) => (c == null || c instanceof Date ? "" : String(c).trim());
const refKey = (r: Ref) => ("id" in r ? r.id : r.new);

interface Draft extends OrgRow {
  org?: string;
  dep?: string;
  above?: string;
  team?: string;
  loc?: string;
  pos?: string;
  parent?: string;
  headcount: number | null;
  orgRef?: Ref;
  depRef?: Ref;
  aboveRef?: Ref;
  posKey?: string;
}

/** Reads the template sheet into a plan for import_org_structure; rows with errors stay out of it. */
export function parseOrgSheet(sheet: CellValue[][], org: OrgData): ParsedOrg {
  const [head = [], ...body] = sheet;
  const index = new Map<Col, number>();
  const unknown: string[] = [];
  head.forEach((h, i) => {
    const t = text(h).replace(/\s*\*$/, "");
    if (!t) return;
    const col = (Object.keys(ORG_COLUMNS) as Col[]).find((c) =>
      [ORG_COLUMNS[c], ...turkishOf(ORG_COLUMNS[c])].some((label) => norm(label) === norm(t)),
    );
    if (col) index.set(col, i);
    else unknown.push(t);
  });
  const missing = index.has("department") || index.has("location") ? [] : [ORG_COLUMNS.department];
  const plan: OrgPlan = {
    organizations: [],
    locations: [],
    departments: [],
    teams: [],
    positions: [],
  };
  if (missing.length) return { rows: [], plan, missing, unknown };

  // Everything already there, under the same keys the plan uses for new records.
  const known = new Map<string, Ref>();
  for (const o of org.organizations) known.set(`o|${norm(o.name)}`, { id: o.id });
  for (const l of org.locations) known.set(`l|${l.organization_id}|${norm(l.name)}`, { id: l.id });
  for (const d of org.departments)
    known.set(`d|${d.organization_id}|${norm(d.name)}`, { id: d.id });
  for (const t of org.teams) known.set(`t|${t.department_id}|${norm(t.name)}`, { id: t.id });
  // Regions and teams may share a name; a file row cannot say which one it means.
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const d of org.departments) {
    const key = `d|${d.organization_id}|${norm(d.name)}`;
    (seen.has(key) ? twice : seen).add(key);
  }
  const existingPos = new Set(org.positions.map((p) => `p|${p.department_id}|${norm(p.name)}`));
  const depName = new Map(org.departments.map((d) => [d.id, d.name]));
  const orgKey = (name: string): Ref => known.get(`o|${norm(name)}`) ?? { new: `o|${norm(name)}` };
  const depKey = (o: Ref, name: string): Ref =>
    known.get(`d|${refKey(o)}|${norm(name)}`) ?? { new: `d|${refKey(o)}|${norm(name)}` };

  const cell = (r: CellValue[], c: Col) => {
    const i = index.get(c);
    return i === undefined ? "" : text(r[i]);
  };
  const above = new Map(org.departments.map((d) => [d.id, d.parent_department_id ?? null]));
  /** What the file says each new department is under; the first row that names it decides. */
  const aboveNew = new Map<string, Ref>();
  const drafts: Draft[] = [];
  const filePos = new Set<string>();
  body.forEach((r, i) => {
    const v = Object.fromEntries(
      (Object.keys(ORG_COLUMNS) as Col[]).map((c) => [c, cell(r, c)]),
    ) as Record<Col, string>;
    if (Object.values(v).every((x) => !x)) return;
    const d: Draft = {
      line: i + 2,
      label: v.position || v.department || v.location || v.organization,
      errors: [],
      org: v.organization || undefined,
      dep: v.department || undefined,
      above: v.above || undefined,
      team: v.team || undefined,
      loc: v.location || undefined,
      pos: v.position || undefined,
      parent: v.parent || undefined,
      headcount: null,
    };
    const long = [v.organization, v.department, v.team, v.location, v.position].some(
      (x) => x.length > 100,
    );
    if (long) d.errors.push(t("Adlar en çok 100 karakter olabilir"));
    if (d.org) d.orgRef = orgKey(d.org);
    else if (org.organizations.length === 1) d.orgRef = { id: org.organizations[0]!.id };
    else if (d.dep || d.loc) d.errors.push(t("Organizasyon yazın: firmada birden fazla var"));
    if (d.above && !d.dep) d.errors.push(t("Üst departman için departman yazın"));
    if (d.team && !d.dep) d.errors.push(t("Ekip için departman yazın"));
    if (d.pos && !d.dep) d.errors.push(t("Pozisyon için departman yazın"));
    if ((d.parent || v.headcount) && !d.pos)
      d.errors.push(t("Bağlı pozisyon ve kadro için pozisyon yazın"));
    if (v.headcount) {
      const n = Number(v.headcount);
      if (Number.isInteger(n) && n >= 1 && n <= 10000) d.headcount = n;
      else d.errors.push(t("Kadro 1 ile 10000 arasında tam sayı olmalı"));
    }
    if (d.orgRef && d.dep) d.depRef = depKey(d.orgRef, d.dep);
    if (
      d.orgRef &&
      [d.dep, d.above].some((n) => n && twice.has(`d|${refKey(d.orgRef!)}|${norm(n)}`))
    )
      d.errors.push(t("Bu adda birden fazla birim var: bunu organizasyon ekranından ekleyin"));
    if (d.depRef && d.above) {
      const up = depKey(d.orgRef!, d.above);
      d.aboveRef = up;
      if (refKey(up) === refKey(d.depRef)) d.errors.push(t("Departman kendi altında olamaz"));
      else if ("id" in d.depRef) {
        // An import only adds; what exists is moved on the chart.
        if (above.get(d.depRef.id) !== refKey(up))
          d.errors.push(t("Bu departman zaten var: üst departmanını şemadan değiştirin"));
      } else {
        const said = aboveNew.get(d.depRef.new);
        if (said && refKey(said) !== refKey(up))
          d.errors.push(t("Bu departman için dosyada iki farklı üst departman yazıyor"));
        else if (!d.errors.length) aboveNew.set(d.depRef.new, up);
      }
    }
    if (d.depRef && d.pos) {
      d.posKey = `p|${refKey(d.depRef)}|${norm(d.pos)}`;
      if (existingPos.has(d.posKey)) d.errors.push(t("Bu pozisyon bu departmanda zaten var"));
      else if (filePos.has(d.posKey)) d.errors.push(t("Bu pozisyon dosyada tekrar ediyor"));
      if (!d.errors.length) filePos.add(d.posKey);
    }
    drafts.push(d);
  });

  // Parents: an existing position or a valid row of this file, by name ("Ad · Departman" when shared).
  const parents = new Map<string, Ref>();
  for (let changed = true; changed;) {
    changed = false;
    const pool = [
      ...org.positions.map((p) => ({
        ref: { id: p.id } as Ref,
        name: norm(p.name),
        dep: norm(depName.get(p.department_id) ?? ""),
      })),
      ...drafts
        .filter((d) => d.posKey && !d.errors.length)
        .map((d) => ({ ref: { new: d.posKey! } as Ref, name: norm(d.pos!), dep: norm(d.dep!) })),
    ];
    const added = new Set(
      drafts.filter((d) => d.depRef && !d.errors.length).map((d) => refKey(d.depRef!)),
    );
    for (const d of drafts) {
      if (!d.errors.length && d.aboveRef && "new" in d.aboveRef && !added.has(d.aboveRef.new)) {
        d.errors.push(t("Üst departman bulunamadı"));
        changed = true;
      }
      if (!d.parent || d.errors.length) continue;
      const [name = "", dep] = d.parent.split(" · ");
      const hits = pool.filter((p) => p.name === norm(name) && (!dep || p.dep === norm(dep)));
      const err =
        hits.length === 0
          ? t("Bağlı olduğu pozisyon bulunamadı")
          : hits.length > 1
            ? t("Bu adla birden fazla pozisyon var: “Pozisyon · Departman” yazın")
            : refKey(hits[0]!.ref) === d.posKey
              ? t("Pozisyon kendine bağlanamaz")
              : null;
      if (err) {
        d.errors.push(err);
        changed = true;
      } else parents.set(d.posKey!, hits[0]!.ref);
    }
  }

  const uppers = new Map(
    drafts
      .filter((d) => d.depRef && d.aboveRef && !d.errors.length)
      .map((d) => [refKey(d.depRef!), d.aboveRef!]),
  );
  const ensure = <T extends { key: string }>(list: T[], item: T): Ref => {
    const have = known.get(item.key);
    if (have) return have;
    list.push(item);
    const ref = { new: item.key };
    known.set(item.key, ref);
    return ref;
  };
  for (const d of drafts) {
    if (d.errors.length) continue;
    if (d.org) ensure(plan.organizations, { key: `o|${norm(d.org)}`, name: d.org });
    const o = d.orgRef!;
    const location = d.loc
      ? ensure(plan.locations, {
          key: `l|${refKey(o)}|${norm(d.loc)}`,
          organization: o,
          name: d.loc,
        })
      : null;
    if (!d.dep) continue;
    const dep =
      "id" in d.depRef!
        ? d.depRef
        : ensure(plan.departments, {
            key: d.depRef!.new,
            organization: o,
            name: d.dep,
            parent: uppers.get(d.depRef!.new) ?? null,
          });
    const team = d.team
      ? ensure(plan.teams, {
          key: `t|${refKey(dep)}|${norm(d.team)}`,
          department: dep,
          name: d.team,
        })
      : null;
    if (d.pos)
      plan.positions.push({
        key: d.posKey!,
        department: dep,
        team,
        location,
        parent: parents.get(d.posKey!) ?? null,
        name: d.pos,
        headcount: d.headcount,
      });
  }
  return {
    rows: drafts.map(({ line, label, errors }) => ({ line, label, errors })),
    plan,
    missing,
    unknown,
  };
}
