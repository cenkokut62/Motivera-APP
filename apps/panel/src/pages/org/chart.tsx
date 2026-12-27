import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from "@motivera/ui";
import { ChevronDown, ChevronRight, Layers, MapPin, Plus, UsersRound } from "@motivera/ui/icons";
import { Briefcase, Building2, GripVertical } from "lucide-react";
import { Fragment, type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  KIND,
  addUnit,
  anchorOf,
  byId,
  childrenOf,
  headcount,
  members,
  nameOf,
  newId,
  rename,
  supports,
  titleFor,
  total,
  unit,
  type Kind,
  type State,
  type Unit,
  above,
  freeName,
  below,
} from "./model";
import { use, Face, AddLine } from "./ui";

/* ---------------------------------------------------------------- chart, top to bottom, every line ends in an arrow */

const line = (on: boolean) => (on ? "bg-primary" : "bg-border-strong");
const Down = ({ on, className }: { on: boolean; className?: string }) => (
  <span
    aria-hidden
    className={cn(
      "absolute size-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent",
      on ? "border-t-primary" : "border-t-border-strong",
      className,
    )}
  />
);
const Link = ({ on }: { on: boolean }) => (
  <span aria-hidden className={cn("relative h-7 w-px", line(on))}>
    <Down on={on} className="bottom-0 left-1/2" />
  </span>
);

const usePath = () => {
  const { s, selected } = use();
  return new Set(selected ? [selected, ...above(s, selected).map((u) => u.id)] : []);
};

/** One line per role: who does it, and which seats are still open. */
function RoleLines({ u }: { u: Unit }) {
  const { s, place } = use();
  const others = members(s, u.id).filter((p) => p.id !== u.head);
  const roles = s.roles.filter((r) => r.unit === u.id);
  const loose = others.filter((p) => !roles.some((r) => r.id === p.role));
  const lines = [
    ...roles.map((r) => ({
      id: r.id as string | null,
      name: r.name,
      people: others.filter((p) => p.role === r.id),
      plan: r.headcount,
    })),
    ...(loose.length
      ? [{ id: null, name: t("Görevi seçilmemiş"), people: loose, plan: null }]
      : []),
  ];
  if (!lines.length) return null;
  return (
    <ul className="border-t border-border px-3 py-1">
      {lines.map((l) => {
        const open = Math.max((l.plan ?? 0) - l.people.length, 0);
        return (
          <li
            key={l.id ?? "loose"}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const who = e.dataTransfer.getData("person");
              if (!who) return;
              e.stopPropagation();
              place(who, u.id, l.id);
            }}
            className="flex flex-col gap-1 py-1.5"
          >
            <span className="flex items-baseline justify-between gap-2 text-xs">
              <span className={cn("font-medium", l.id === null && "text-warning")}>{l.name}</span>
              <span className="text-foreground-muted tabular-nums">
                {l.people.length}
                {l.plan ? ` / ${l.plan}` : ""}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {l.people.slice(0, 6).map((p) => (
                <Face key={p.id} p={p} />
              ))}
              {l.people.length > 6 && (
                <span className="text-xs text-foreground-muted">+{l.people.length - 6}</span>
              )}
              {Array.from({ length: Math.min(open, 3) }, (_, i) => (
                <span
                  key={i}
                  title={t("Açık kadro")}
                  className="size-6.5 rounded-full border border-dashed border-border-strong"
                />
              ))}
              {open > 3 && (
                <span className="text-xs text-foreground-muted">
                  +{open - 3} {t("açık")}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const hoverOnly =
  "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100";

function Card({ u }: { u: Unit }) {
  const {
    s,
    selected,
    select,
    move,
    place,
    marks,
    showRoles,
    location,
    isFolded,
    fold,
    set,
    company,
    scope,
    canEdit,
    seesStaff,
  } = use();
  const path = usePath();
  const [over, setOver] = useState(false);
  const head = s.people.find((p) => p.id === u.head);
  const roles = s.roles.filter((r) => r.unit === u.id);
  const subs = childrenOf(s, u.id).length;
  const step = marks.get(u.id);
  const chosen = byId(s, scope || selected);
  const linked =
    chosen &&
    chosen.id !== u.id &&
    ((chosen.kind === "project" && supports(u, chosen.id)) ||
      (u.kind === "project" && supports(chosen, u.id)));
  const helpers =
    u.kind === "project" && (selected === u.id || scope === u.id)
      ? s.units.filter((x) => x.org === company.id && supports(x, u.id))
      : [];
  const served =
    u.serves === "all"
      ? t("Tüm projelere bakar")
      : u.serves?.length
        ? t("Baktığı: {names}", { names: u.serves.map((id) => byId(s, id)?.name).join(", ") })
        : "";
  const dim =
    location !== "" && head?.location !== location && !roles.some((r) => r.location === location);
  const hasProjects = s.units.some((x) => x.org === company.id && x.kind === "project");
  const add = (kind: Kind) => {
    const name = freeName(s, company.id, u.id, KIND[kind].blank);
    const u2 = unit(newId(), company.id, kind, name, u.id, null, {
      title: titleFor(s, kind, name),
    });
    const next = { ...s, units: [...s.units, u2] };
    set(next);
    select(u2.id, next);
  };
  return (
    <div
      id={`unit-${u.id}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDropCapture={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const dragged = e.dataTransfer.getData("unit");
        if (dragged) move(dragged, u.id);
        const who = e.dataTransfer.getData("person");
        if (who) place(who, u.id, roles.length === 1 ? roles[0]!.id : null);
      }}
      className={cn(
        "group relative w-full max-w-72 scroll-mt-32 rounded-card border bg-surface transition-[border-color,box-shadow,opacity]",
        selected === u.id
          ? "border-primary shadow-(--shadow-pop)"
          : path.has(u.id)
            ? "border-primary/50"
            : "border-border hover:border-border-strong",
        (over || linked) && "border-2 border-dashed border-primary",
        step !== undefined && "ring-4 ring-primary/20",
        dim && "opacity-35",
      )}
    >
      {step !== undefined && (
        <span className="absolute -top-2.5 -left-2.5 z-10 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-on-primary">
          {step}
        </span>
      )}
      <span
        className={cn("absolute top-2 right-2 z-10 flex items-center gap-1", !canEdit && "hidden")}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t("{name} altına ekle", { name: u.name })}
              title={t("Altına ekle")}
              className={cn(
                "grid size-6 place-items-center rounded-full text-foreground-muted hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring",
                hoverOnly,
              )}
            >
              <Plus className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="z-[60]">
            {(
              (u.kind === "project"
                ? ["region", "team"]
                : u.kind === "region" || u.kind === "team"
                  ? ["team"]
                  : [
                      "department",
                      ...(hasProjects ? ["project"] : []),
                      "region",
                      "team",
                      ...(u.kind === "executive" ? ["executive"] : []),
                    ]) as Kind[]
            ).map((k) => (
              <DropdownMenuItem key={k} onSelect={() => add(k)}>
                <Plus />
                {t("{kind} ekle", { kind: KIND[k].label })}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span
          draggable
          onDragStart={(e) => e.dataTransfer.setData("unit", u.id)}
          title={t("Sürükleyip başka kartın üstüne bırakın")}
          className={cn("cursor-grab text-foreground-muted", hoverOnly)}
        >
          <GripVertical aria-hidden className="size-4" />
        </span>
      </span>
      <button
        type="button"
        onClick={() => select(u.id)}
        aria-pressed={selected === u.id}
        className="flex w-full flex-col gap-2 rounded-card p-3 text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="mr-14 flex min-w-0 flex-col">
          {(u.kind === "project" || u.kind === "region" || u.kind === "team") && (
            <span className="text-xs text-foreground-muted">{KIND[u.kind].label}</span>
          )}
          <span className="font-heading text-[0.9375rem] leading-snug font-semibold">{u.name}</span>
        </span>
        {seesStaff && (
          <span className="flex min-w-0 items-center gap-2.5">
            {head ? (
              <Avatar name={head.name} id={head.id} size={36} />
            ) : (
              <span className="size-9 shrink-0 rounded-full border border-dashed border-warning" />
            )}
            <span className="min-w-0 text-sm leading-tight">
              <span className={cn("block truncate font-semibold", !head && "text-warning")}>
                {head?.name ?? t("Seçilmedi")}
              </span>
              {u.kind !== "executive" && (
                <span className="block truncate text-xs text-foreground-muted">{u.title}</span>
              )}
            </span>
          </span>
        )}
        {served && (
          <span className="self-start rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
            {served}
          </span>
        )}
      </button>
      {showRoles &&
        seesStaff &&
        (u.kind !== "executive" || members(s, u.id).some((p) => p.id !== u.head)) && (
          <RoleLines u={u} />
        )}
      {seesStaff && isFolded(u) && ownsLevel(s, u.id) && <SubRows u={u} />}
      {helpers.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2 text-xs text-foreground-muted">
          {t("Destek:")}
          {helpers.map((x) => {
            const who = s.people.find((p) => p.id === (x.contacts?.[u.id] || x.head));
            return (
              <span key={x.id} className="flex items-center gap-1">
                {who && <Face p={who} size={20} />}
                {x.name}
              </span>
            );
          })}
        </p>
      )}
      {u.kind !== "executive" && (
        <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-xs text-foreground-muted">
          {subs > 0 ? (
            <button
              type="button"
              aria-expanded={!isFolded(u)}
              onClick={() => fold(u)}
              className="flex items-center gap-1 hover:text-foreground"
            >
              {isFolded(u) ? (
                <ChevronRight className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
              {t("{n} alt birim", { n: subs })}
            </button>
          ) : (
            <span />
          )}
          <span className={cn("tabular-nums", !seesStaff && "hidden")}>
            {subs > 0
              ? t("Toplam {n} kişi", { n: headcount(s, u.id) })
              : t("{n} kişi", { n: headcount(s, u.id) })}
          </span>
        </div>
      )}
    </div>
  );
}

/** Teams stack straight down under their unit: one indent, never growing. */
function Stack({ parent, nested }: { parent: string; nested?: boolean }) {
  const { s, isFolded, shown } = use();
  const path = usePath();
  const kids = childrenOf(s, parent).filter(shown);
  if (!kids.length || isFolded(byId(s, parent)!)) return null;
  return (
    <ul className="w-full max-w-72">
      {kids.map((u, i) => {
        const on = path.has(u.id);
        return (
          <li key={u.id} className={cn("relative pt-3", nested ? "pl-3" : "pl-5")}>
            <span
              aria-hidden
              className={cn(
                "absolute top-0 w-px",
                nested ? "left-0.5" : "left-1.5",
                line(on),
                i === kids.length - 1 ? "h-12" : "h-full",
              )}
            />
            <span
              aria-hidden
              className={cn(
                "absolute top-12 h-px",
                nested ? "left-0.5 w-2.5" : "left-1.5 w-3.5",
                line(on),
              )}
            />
            <span
              aria-hidden
              className={cn(
                "absolute top-12 size-0 -translate-x-full -translate-y-1/2 border-y-[5px] border-l-[7px] border-y-transparent",
                nested ? "left-3" : "left-5",
                on ? "border-l-primary" : "border-l-border-strong",
              )}
            />

            <Card u={u} />
            <Stack parent={u.id} nested />
          </li>
        );
      })}
    </ul>
  );
}

/** A unit that holds projects or departments opens its own full-width level below. */
const ownsLevel = (s: State, id: string) => childrenOf(s, id).some((c) => c.kind !== "team");

/** A folded unit shows its level as rows instead of a subtree. */
function SubRows({ u }: { u: Unit }) {
  const { s, select } = use();
  return (
    <ul className="border-t border-border">
      {childrenOf(s, u.id).map((c) => {
        const n = total(s, [c.id, ...below(s, c.id)]);
        const head = s.people.find((p) => p.id === c.head);
        return (
          <li key={c.id} className="border-b border-border last:border-0">
            <button
              type="button"
              onClick={() => select(c.id)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              {head ? (
                <Avatar name={head.name} id={head.id} size={24} />
              ) : (
                <span className="size-6 shrink-0 rounded-full border border-dashed border-warning" />
              )}
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="block truncate text-xs text-foreground-muted">
                  {head?.name ?? t("yönetici yok")}
                </span>
              </span>
              <span className="text-right text-xs text-foreground-muted tabular-nums">
                {t("{n} kişi", { n: n.filled })}
                {n.open > 0 && (
                  <span className="block text-warning">{t("{n} açık", { n: n.open })}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** As many columns as fit; the rest wrap to the next row, never sideways. */
function Branch({ kids }: { kids: Unit[] }) {
  const { s, isFolded, shown } = use();
  const path = usePath();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current!;
    // A frame later, or the browser reports a resize loop while the rows reflow.
    const seen = new ResizeObserver(() => requestAnimationFrame(() => setWidth(el.clientWidth)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const cell = kids.some((u) => u.kind === "project") ? 260 : 232;
  const cols = Math.max(1, Math.floor(width / cell));
  const owns = (u: Unit) => ownsLevel(s, u.id) && !isFolded(u);
  const owners = kids.filter(owns);
  const plain = kids.filter((u) => !owns(u));
  const rows: Unit[][] = [];
  for (let i = 0; i < plain.length; i += cols) rows.push(plain.slice(i, i + cols));
  // A single owner stays beside its siblings; its level opens below the row, joined by an elbow.
  const joined = owners.length === 1 && plain.length > 0 && plain.length < cols ? owners[0]! : null;
  if (joined) rows[0]!.push(joined);
  const at = joined ? (((cols - plain.length - 1) / 2 + plain.length + 0.5) / cols) * 100 : 50;
  const level = (u: Unit) => <Branch kids={childrenOf(s, u.id).filter(shown)} />;
  // Each owner gets a row to itself, so its line runs straight down and nothing crosses.
  if (!joined) rows.push(...owners.map((u) => [u]));
  const trunk = kids.some((u) => path.has(u.id));
  const many = rows.length > 1;
  /** From the trunk in the middle to the column on the selected path. */
  const reach = (row: Unit[]) => {
    const j = row.findIndex((u) => path.has(u.id));
    const x = (((many ? 0 : (cols - row.length) / 2) + j + 0.5) / cols) * 100;
    return { left: `${Math.min(x, 50)}%`, width: `${Math.abs(x - 50)}%` };
  };
  return (
    <div ref={box} className="w-full">
      {rows.map((row, r) => {
        const own = !joined && owns(row[0]!);
        return (
          <div key={row[0]!.id}>
            <div className={cn("relative flex", (!many || own) && "justify-center")}>
              {r === 0 && (
                <span aria-hidden className={cn("absolute top-0 left-1/2 h-5 w-px", line(trunk))} />
              )}
              {many && r === 0 && (
                <span aria-hidden className="absolute top-5 left-0 h-px w-1/2 bg-border-strong" />
              )}
              {r < rows.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute bottom-0 left-0 w-px bg-border-strong",
                    r === 0 ? "top-5" : "top-0",
                  )}
                />
              )}
              {r > 0 && (
                <span aria-hidden className="absolute top-0 left-0 h-5 w-px bg-border-strong" />
              )}
              {row.map((u, i) => (
                <div
                  key={u.id}
                  className="relative flex min-w-0 flex-col items-center px-2 pt-12"
                  style={{ width: own ? "100%" : `${100 / cols}%` }}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-5 h-px bg-border-strong",
                      i === 0 ? (many ? "left-0" : "left-1/2") : "left-0",
                      i === row.length - 1 ? "right-1/2" : "right-0",
                    )}
                  />
                  <span
                    aria-hidden
                    className={cn("absolute top-5 left-1/2 h-7 w-px", line(path.has(u.id)))}
                  />
                  <Down on={path.has(u.id)} className="top-[41px] left-1/2" />
                  <div
                    className={cn(
                      "flex w-full flex-col items-center",
                      u.kind === "project" && "max-w-80 rounded-card bg-primary/5 p-2 pb-3",
                    )}
                  >
                    <Card u={u} />
                    {!own && u !== joined && <Stack parent={u.id} />}
                  </div>
                  {u === joined && !isFolded(u) && (
                    <span aria-hidden className={cn("w-px flex-1", line(path.has(u.id)))} />
                  )}
                  {own && !isFolded(u) && (
                    <>
                      <span aria-hidden className={cn("h-3 w-px", line(path.has(u.id)))} />
                      {level(u)}
                    </>
                  )}
                </div>
              ))}
              {!own && row.some((u) => path.has(u.id)) && (
                <span aria-hidden className="absolute top-5 h-px bg-primary" style={reach(row)} />
              )}
            </div>
            {joined && !isFolded(joined) && (
              <>
                <div aria-hidden className="relative h-6">
                  <span
                    className={cn("absolute top-0 h-3 w-px", line(path.has(joined.id)))}
                    style={{ left: `${at}%` }}
                  />
                  <span
                    className={cn("absolute top-3 h-px", line(path.has(joined.id)))}
                    style={{ left: `${Math.min(at, 50)}%`, width: `${Math.abs(at - 50)}%` }}
                  />
                  <span
                    className={cn("absolute top-3 left-1/2 h-3 w-px", line(path.has(joined.id)))}
                  />
                </div>
                {level(joined)}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Chart() {
  const { s, company, select, isFolded, shown } = use();
  const path = usePath();
  const roots = s.units.filter((u) => u.org === company.id && !u.parent && shown(u));
  // Executives in a single line are stacked in the middle; the branches open under the last one.
  const chain: Unit[] = [];
  let next = roots.length === 1 ? roots[0] : undefined;
  while (next) {
    chain.push(next);
    const kids: Unit[] = childrenOf(s, next.id).filter(shown);
    next = kids.length === 1 && kids[0]!.kind === "executive" ? kids[0] : undefined;
  }
  const last = chain[chain.length - 1];
  const kids = last ? (isFolded(last) ? [] : childrenOf(s, last.id).filter(shown)) : roots;
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => select(null)}
        className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold"
      >
        <Building2 className="size-4" />
        {company.name}
      </button>
      {chain.map((u) => (
        <div key={u.id} className="flex w-full flex-col items-center">
          <Link on={path.has(u.id)} />
          <Card u={u} />
        </div>
      ))}
      {kids.length > 0 && (
        <>
          <span aria-hidden className={cn("h-3 w-px", line(kids.some((u) => path.has(u.id))))} />
          <Branch kids={kids} />
        </>
      )}
      {!roots.length && (
        <p className="mt-6 text-sm text-foreground-muted">
          {t("Siz cevapladıkça şema burada çizilir.")}
        </p>
      )}
    </div>
  );
}

type Pending = { after: string; parent: string | null; kind: Kind };

/** A row's name stays local until Enter or leaving, so typing never saves letter by letter. */
function LineInput({
  id,
  value,
  reset,
  onCommit,
  onKeys,
}: {
  id: string;
  value: string;
  /** Changing it empties the line for the next name. */
  reset?: string;
  onCommit: (name: string) => void;
  onKeys: (e: KeyboardEvent<HTMLInputElement>, name: string) => void;
}) {
  const [name, setName] = useState(value);
  useEffect(() => setName(value), [value, reset]);
  return (
    <input
      id={id}
      autoFocus={!value}
      aria-label={t("Birim adı")}
      value={name}
      onChange={(e) => setName(e.target.value)}
      // The DOM value, so a line emptied by Escape is not saved on its way out.
      onBlur={(e) => onCommit(e.currentTarget.value.trim())}
      onKeyDown={(e) => onKeys(e, name.trim())}
      className="h-9 min-w-0 flex-1 rounded-control bg-transparent px-2 text-sm focus:bg-surface-muted focus:outline-2 focus:outline-ring"
    />
  );
}

const lineIcon = (kind: Kind) =>
  kind === "project" ? (
    <Briefcase className="size-4 shrink-0 text-primary" />
  ) : kind === "region" ? (
    <MapPin className="size-4 shrink-0 text-foreground-muted" />
  ) : kind === "team" ? (
    <UsersRound className="size-4 shrink-0 text-foreground-muted" />
  ) : (
    <Layers className="size-4 shrink-0 text-foreground-muted" />
  );

/** The same structure as lines: Enter adds beside, Tab moves under the one above, Shift+Tab up. */
export function ListView() {
  const { s, set, select, company, seesStaff } = use();
  const [pending, setPending] = useState<Pending | null>(null);
  const rows: { u: Unit; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) =>
    s.units
      .filter((u) => u.org === company.id && u.parent === parent)
      .forEach((u) => (rows.push({ u, depth }), walk(u.id, depth + 1)));
  walk(null, 0);
  const depthOf = (id: string | null) => (id ? above(s, id).length + 1 : 0);
  /** The sibling a Tab would move this row under. */
  const before = (parent: string | null, id: string) => {
    const siblings = s.units.filter((x) => x.org === company.id && x.parent === parent);
    return siblings[siblings.findIndex((x) => x.id === id) - 1];
  };
  const add = (p: Pending, name: string) => {
    const [next, id] = addUnit(s, company.id, p.kind, name, p.parent);
    set(next);
    return id;
  };
  const pendingLine = pending && (
    <li
      className="flex items-center gap-2 border-t border-border py-1"
      style={{ paddingLeft: `${depthOf(pending.parent) * 1.75}rem` }}
    >
      {lineIcon(pending.kind)}
      <LineInput
        id="line-new"
        value=""
        reset={pending.after}
        onCommit={(name) => (name && add(pending, name), setPending(null))}
        onKeys={(e, name) => {
          if (e.key === "Escape") {
            e.currentTarget.value = "";
            setPending(null);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (!name) return setPending(null);
            const id = add(pending, name);
            setPending({ ...pending, after: id });
            (e.target as HTMLInputElement).value = "";
          }
          if (e.key !== "Tab") return;
          const up = byId(s, pending.parent);
          const row = byId(s, pending.after);
          const prev = row && [row, ...above(s, row.id)].find((x) => x.parent === pending.parent);
          if (e.shiftKey ? !up : !prev) return;
          e.preventDefault();
          setPending({ ...pending, parent: e.shiftKey ? up!.parent : prev!.id });
        }}
      />
    </li>
  );
  return (
    <div>
      <p className="mb-2 text-[0.8125rem] text-foreground-muted">
        {t("Enter yeni satır açar, Tab üstteki birimin altına alır, Shift+Tab bir üste çıkarır.")}
      </p>
      <ul>
        {rows.map(({ u, depth }) => (
          <Fragment key={u.id}>
            <li
              className="flex items-center gap-2 border-t border-border py-1"
              style={{ paddingLeft: `${depth * 1.75}rem` }}
            >
              {lineIcon(u.kind)}
              <LineInput
                id={`line-${u.id}`}
                value={u.name}
                onCommit={(name) => name && name !== u.name && set(rename(s, u.id, name))}
                onKeys={(e, name) => {
                  const renamed = name && name !== u.name ? rename(s, u.id, name) : s;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                    setPending({ after: u.id, parent: u.parent, kind: u.kind });
                  }
                  if (e.key !== "Tab") return;
                  const up = byId(s, u.parent);
                  const prev = before(u.parent, u.id);
                  if (e.shiftKey ? !up : !prev) return;
                  e.preventDefault();
                  const parent = e.shiftKey ? up!.parent : prev!.id;
                  // Name and place go in one change, or the second would undo the first.
                  set({
                    ...renamed,
                    units: renamed.units.map((x) => (x.id === u.id ? { ...x, parent } : x)),
                  });
                  setTimeout(() => document.getElementById(`line-${u.id}`)?.focus(), 30);
                }}
              />
              {seesStaff && (
                <span className="hidden text-xs text-foreground-muted sm:block">
                  {u.head ? nameOf(s, u.head) : t("yönetici yok")}
                </span>
              )}
              <Button variant="ghost" size="sm" onClick={() => select(u.id)}>
                {t("Aç")}
                <ChevronRight />
              </Button>
            </li>
            {pending?.after === u.id && pendingLine}
          </Fragment>
        ))}
      </ul>
      <AddLine
        hint={t("Departman ekle, Enter")}
        className="mt-3 max-w-sm"
        onAdd={(n) => set(addUnit(s, company.id, "department", n, anchorOf(s, company.id))[0])}
      />
    </div>
  );
}
