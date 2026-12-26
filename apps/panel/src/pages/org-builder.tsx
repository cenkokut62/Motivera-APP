import { t } from "@motivera/ui/i18n";
import {
  AvatarStack,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DropdownMenuItem,
  EmptyState,
  IconTile,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SearchList,
  cn,
  toast,
} from "@motivera/ui";
import {
  ChevronDown,
  ChevronRight,
  Layers,
  Plus,
  Route,
  Search,
  UserRound,
  UsersRound,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { staffing } from "./org-chart/layout";
import { type Kind, type NameEdit, type Removal, writeError } from "./org-dialogs";
import {
  departmentsBelow,
  holders,
  leadPosition,
  managerLabel,
  positionsAbove,
  positionsBelow,
} from "./org-health";
import { RowMenu, type Selected } from "./org-panel";
import { Choose, type Option } from "./flow-editor/controls";
import type { Named, OrgData, Position } from "./organization";

interface Props {
  data: OrgData;
  company: Named;
  canEdit: boolean;
  onSelect: (s: Selected) => void;
  onSaved: () => void;
  onName: (e: NameEdit) => void;
  onRemove: (r: Removal) => void;
}
type Department = OrgData["departments"][number];

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");
/** Ready names for an empty department: one tap each. */
const SUGGESTED = ["Müdürü", "Sorumlusu", "Uzmanı"]; // i18n-stored
const NONE = "none";
/** A longer list starts closed: the names are found first. */
const OPEN_UP_TO = 12;

/** Writes and says why not; true when it worked. */
async function write(
  kind: Kind,
  run: PromiseLike<{ error: { code?: string; message: string } | null }>,
) {
  const { error } = await run;
  if (error) toast.error(writeError(kind, error));
  return !error;
}

/** The structure built where it is read: every department a card, everything added by typing its name. */
export function OrgBuilder(props: Props) {
  const { company, canEdit } = props;
  // Kept until the reload brings them, so a second name typed at once already sees the first.
  const [added, setAdded] = useState<Position[]>([]);
  // Once reloaded it is forgotten here, or a position deleted later would come back from this list.
  useEffect(() => {
    setAdded((list) => list.filter((a) => !props.data.positions.some((p) => p.id === a.id)));
  }, [props.data.positions]);
  const data: OrgData = {
    ...props.data,
    positions: [
      ...props.data.positions,
      ...added.filter((a) => !props.data.positions.some((p) => p.id === a.id)),
    ],
  };
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const departments = data.departments.filter((d) => d.organization_id === company.id);
  const matches = (d: Department) =>
    fold(d.name).includes(q) ||
    data.positions.some(
      (p) =>
        p.department_id === d.id &&
        (fold(p.name).includes(q) || holders(data, p.id).some((x) => fold(x.name).includes(q))),
    );
  const found = q ? departments.filter(matches) : [];
  async function addPosition(departmentId: string, name: string, parent: string | null) {
    const { data: made, error } = await supabase
      .from("positions")
      .insert({ department_id: departmentId, name, parent_position_id: parent })
      .select("id")
      .single();
    if (error) {
      toast.error(writeError("position", error));
      return false;
    }
    setAdded((list) => [
      ...list,
      {
        id: made.id as string,
        name,
        department_id: departmentId,
        parent_position_id: parent,
        team_id: null,
        location_id: null,
        headcount: null,
      },
    ]);
    props.onSaved();
    return true;
  }
  const noRoles = !data.positions.some((p) => departments.some((d) => d.id === p.department_id));

  const childrenOf = (id: string | null) =>
    departments.filter((d) => (d.parent_department_id ?? null) === id);

  const addDepartment = (name: string, parent: string | null) =>
    write(
      "department",
      supabase
        .from("departments")
        .insert({ name, organization_id: company.id, parent_department_id: parent }),
    ).then((ok) => {
      if (ok) props.onSaved();
      return ok;
    });

  const card = (d: Department) => (
    <Card
      {...props}
      data={data}
      department={d}
      startOpen={departments.length <= OPEN_UP_TO || Boolean(q)}
      onSubDepartment={(name) => addDepartment(name, d.id)}
      onPosition={(name, parent) => addPosition(d.id, name, parent)}
    />
  );
  const branch = (d: Department): ReactNode => (
    <li key={d.id} className="flex flex-col gap-3">
      {card(d)}
      {childrenOf(d.id).length > 0 && (
        <ul className="ml-3 flex flex-col gap-3 border-l-2 border-border pl-3 sm:ml-6 sm:pl-6">
          {childrenOf(d.id).map(branch)}
        </ul>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-sm">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
        />
        <Input
          type="search"
          aria-label={t("Kişi, görev veya departman ara")}
          placeholder={t("Kişi, görev veya departman ara")}
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {q && found.length === 0 && (
        <div className="framed py-6">
          <EmptyState
            illustration="search"
            title={t("Sonuç yok")}
            description={t("Yazımı kontrol edin ya da daha kısa bir arama deneyin.")}
          />
        </div>
      )}
      {canEdit && noRoles && departments.length > 0 && !q && (
        <TopRole departments={departments} onAdd={addPosition} />
      )}
      <ul key={q ? "found" : "tree"} className="flex flex-col gap-3">
        {q ? found.map((d) => <li key={d.id}>{card(d)}</li>) : childrenOf(null).map(branch)}
      </ul>
      {canEdit && !q && (
        <QuickAdd
          label={t("Departman ekle")}
          placeholder={t("Departmanın adı, örn. Muhasebe")}
          onAdd={(name) => addDepartment(name, null)}
          className="h-12 w-full justify-center border border-dashed border-border-strong/60"
        />
      )}
    </div>
  );
}

function Card({
  data,
  canEdit,
  department: d,
  onSelect,
  onSaved,
  onName,
  onRemove,
  onSubDepartment,
  onPosition,
  startOpen,
}: Props & {
  department: Department;
  startOpen: boolean;
  onSubDepartment: (name: string) => Promise<boolean>;
  onPosition: (name: string, parent: string | null) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(startOpen);
  const [moving, setMoving] = useState(false);
  const [move, setMove] = useState<{ person: string; to: Position } | null>(null);
  /** Chosen by hand for the next roles; undefined: the guess. */
  const [boss, setBoss] = useState<string>();
  const [saving, setSaving] = useState(false);
  const { permissions } = usePanel();
  const canAssign = permissions.has("employees.edit") && data.people.length > 0;
  const positions = data.positions.filter((p) => p.department_id === d.id);
  const head = data.people.find((p) => p.id === d.manager_employee_id);
  const lead = leadPosition(data, d.id);
  const teams = data.teams.filter((t) => t.department_id === d.id);
  const members = positions.flatMap((p) => holders(data, p.id));
  const below = departmentsBelow(data.departments, d.id).size;

  /** Anyone of the company but the position itself and those below it: no circles. */
  const bossesOf = (id: string) => {
    const below = positionsBelow(data.positions, id);
    return [
      { value: NONE, label: t("Kimseye, en üstte") },
      ...data.positions
        .filter((x) => inCompany.has(x.department_id) && x.id !== id && !below.has(x.id))
        .map((x) => ({ value: x.id, label: managerLabel(data, x) })),
    ];
  };
  async function report(id: string, to: string) {
    const ok = await write(
      "position",
      supabase
        .from("positions")
        .update({ parent_position_id: to === NONE ? null : to })
        .eq("id", id),
    );
    if (ok) onSaved();
  }
  const parentId = boss ?? lead?.id ?? NONE;
  const addPosition = (name: string) => onPosition(name, parentId === NONE ? null : parentId);
  const inCompany = new Set(
    data.departments.filter((x) => x.organization_id === d.organization_id).map((x) => x.id),
  );
  const bosses: Option[] = [
    [NONE, t("Kimseye, en üstte")],
    ...data.positions
      .filter((p) => inCompany.has(p.department_id))
      .map((p): Option => [p.id, managerLabel(data, p)]),
  ];

  async function rename(kind: "department" | "position", id: string, name: string) {
    const table = supabase.from(kind === "department" ? "departments" : "positions");
    if (await write(kind, table.update({ name }).eq("id", id))) onSaved();
  }

  async function setHead(id: string) {
    const ok = await write(
      "department",
      supabase.from("departments").update({ manager_employee_id: id }).eq("id", d.id),
    );
    if (!ok) return;
    // Reporting lines drive approvals: they are offered, never changed by themselves.
    const chosen = data.people.find((p) => p.id === id);
    const top = data.positions.find((p) => p.id === chosen?.position_id);
    // Never one above the manager's own position: that would make a circle.
    const above = top ? positionsAbove(data.positions, top.id) : new Set<string>();
    const loose = top
      ? positions.filter((p) => !p.parent_position_id && p.id !== top.id && !above.has(p.id))
      : [];
    toast.success(t("{name} artık {name2} müdürü", { name: chosen?.name ?? "", name2: d.name }), {
      duration: loose.length ? 10_000 : undefined,
      action:
        top && loose.length
          ? {
              label: t("{count} görevi ona bağla", { count: loose.length }),
              onClick: () => {
                void write(
                  "position",
                  supabase
                    .from("positions")
                    .update({ parent_position_id: top.id })
                    .in(
                      "id",
                      loose.map((p) => p.id),
                    ),
                ).then((done) => done && onSaved());
              },
            }
          : undefined,
    });
    onSaved();
  }

  /** A person has one position, so this takes them out of the old one. */
  async function assign(personId: string, to: Position) {
    const { data: rows, error } = await supabase
      .from("employees")
      .update({ position_id: to.id })
      .eq("id", personId)
      .select("id");
    setMove(null);
    if (error) return toast.error(writeError("position", error));
    if (!rows?.length) return toast.error(t("Bu kişiyi taşıma yetkiniz yok"));
    toast.success(t("Kişi yeni görevine alındı"));
    onSaved();
  }

  async function moveDepartment(parent: string) {
    setMoving(false);
    const ok = await write(
      "department",
      supabase
        .from("departments")
        .update({ parent_department_id: parent === NONE ? null : parent })
        .eq("id", d.id),
    );
    if (ok) onSaved();
  }
  const places = [
    { value: NONE, label: t("En üste, doğrudan şirketin altına") },
    ...data.departments
      .filter(
        (x) =>
          inCompany.has(x.id) &&
          x.id !== d.id &&
          !departmentsBelow(data.departments, d.id).has(x.id),
      )
      .map((x) => ({ value: x.id, label: x.name })),
  ];
  const mover = data.people.find((p) => p.id === move?.person);

  const everyone = data.people.map((p) => ({
    value: p.id,
    label: p.name,
    detail: data.positions.find((x) => x.id === p.position_id)?.name,
  }));

  return (
    <section
      aria-label={t("{name} departmanı", { name: d.name })}
      className="framed overflow-hidden"
    >
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-expanded={open}
          aria-label={
            open
              ? t("{name}: görevleri gizle", { name: d.name })
              : t("{name}: görevleri göster", { name: d.name })
          }
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </Button>
        <IconTile icon={Layers} size="md" />
        <div className="min-w-44 flex-1">
          <h2 className="font-heading text-base font-semibold">
            <InlineName
              value={d.name}
              label={t("Departman adı")}
              canEdit={canEdit}
              onSave={(name) => void rename("department", d.id, name)}
            />
          </h2>
          <p className="text-[0.8125rem] text-foreground-muted">
            {[
              t("{count} görev", { count: positions.length }),
              data.filled && t("{count} kişi", { count: members.length }),
              below > 0 && t("{count} alt departman", { count: below }),
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
        {canEdit && (
          <span className="sm:order-last">
            <RowMenu
              label={d.name}
              onEdit={() => onSelect({ kind: "department", id: d.id })}
              onDelete={() => onRemove({ kind: "department", id: d.id, name: d.name })}
            >
              <DropdownMenuItem onSelect={() => onName({ kind: "team", parentId: d.id, name: "" })}>
                <UsersRound />
                {t("Ekip ekle")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setMoving(true)}>
                <Route />
                {t("Başka departmanın altına taşı")}
              </DropdownMenuItem>
            </RowMenu>
          </span>
        )}
        <AvatarStack people={members} max={4} size={28} />
        {canEdit && data.people.length > 0 ? (
          <PersonPicker
            label={t("{name} müdürü", { name: d.name })}
            options={everyone}
            value={d.manager_employee_id ?? ""}
            onPick={(id) => void setHead(id)}
          >
            <Button
              variant="secondary"
              size="sm"
              className={cn(!head && "border-warning/50 text-warning")}
            >
              <UserRound />
              {head ? t("Müdür: {name}", { name: head.name }) : t("Müdürü seç")}
            </Button>
          </PersonPicker>
        ) : (
          head && <Badge tone="neutral">{t("Müdür: {name}", { name: head.name })}</Badge>
        )}
      </header>

      {open && (
        <ul className="divide-y divide-border border-t border-border bg-surface">
          {positions.map((p) => (
            <Role
              key={p.id}
              data={data}
              position={p}
              team={teams.find((t) => t.id === p.team_id)?.name}
              isHead={head?.position_id === p.id}
              canEdit={canEdit}
              onRename={(name) => void rename("position", p.id, name)}
              bosses={bossesOf(p.id)}
              onBoss={(to) => void report(p.id, to)}
              picker={
                canAssign && (
                  <PersonPicker
                    label={t("{name} görevine kişi ekle", { name: p.name })}
                    options={everyone.filter(
                      (o) => !holders(data, p.id).some((x) => x.id === o.value),
                    )}
                    value=""
                    onPick={(person) => setMove({ person, to: p })}
                  >
                    <Button variant="ghost" size="sm">
                      <Plus />
                      {t("Kişi")}
                    </Button>
                  </PersonPicker>
                )
              }
              menu={
                canEdit && (
                  <RowMenu
                    label={p.name}
                    onEdit={() => onSelect({ kind: "position", id: p.id })}
                    onDelete={() => onRemove({ kind: "position", id: p.id, name: p.name })}
                  />
                )
              }
            />
          ))}
        </ul>
      )}

      {canEdit && open && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-3 py-2">
          <QuickAdd
            label={t("Görev ekle")}
            placeholder={t("Görevin adı, örn. Satış Temsilcisi")}
            onAdd={addPosition}
            extra={
              bosses.length > 1 && (
                <label className="flex w-full flex-wrap items-center gap-2 text-[0.8125rem] text-foreground-muted">
                  {t("Kime bağlı?")}
                  <Choose
                    label={t("Yeni görev kime bağlı")}
                    value={parentId}
                    options={bosses}
                    onChange={setBoss}
                    className="h-9 w-auto min-w-56"
                  />
                </label>
              )
            }
          />
          <QuickAdd
            label={t("Alt departman")}
            placeholder={t("Alt departmanın adı")}
            onAdd={onSubDepartment}
          />
          {positions.length < SUGGESTED.length && (
            <span className="flex flex-wrap gap-1.5">
              {SUGGESTED.map((x) => `${d.name} ${x}`)
                .filter((name) => !positions.some((p) => p.name === name))
                .map((name) => (
                  <button
                    key={name}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setSaving(true);
                      void addPosition(name).then(() => setSaving(false));
                    }}
                    className="rounded-full border border-border px-3 py-1 text-[0.8125rem] text-foreground-muted hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    + {name}
                  </button>
                ))}
            </span>
          )}
        </footer>
      )}
      <ConfirmDialog
        open={move !== null}
        onOpenChange={(o) => !o && setMove(null)}
        title={t("{name} “{name2}” görevine alınsın mı?", {
          name: mover?.name ?? "",
          name2: move?.to.name ?? "",
        })}
        points={[
          t("Şu anki görevi: {x}. Bir kişi tek görevde olur.", {
            x: data.positions.find((p) => p.id === mover?.position_id)?.name ?? "yok",
          }),
          t("Yöneticisi ve ona bağlı kişilerin onay akışı yeni göreve göre değişir."),
        ]}
        confirmLabel={t("Göreve al")}
        onConfirm={() => move && void assign(move.person, move.to)}
      />
      <Dialog open={moving} onOpenChange={setMoving}>
        <DialogContent
          icon={Route}
          title={t("{name} neyin altında olsun?", { name: d.name })}
          description={t(
            "Şemadaki yeri değişir. Onaylar görevlerin yöneticisine gitmeye devam eder.",
          )}
        >
          <SearchList
            label={t("Departman")}
            placeholder={t("Departman adı yazın")}
            options={places}
            value={d.parent_department_id ?? NONE}
            onPick={(v) => void moveDepartment(v)}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Asked once, while the company has no position: everything added later can report to it. */
function TopRole({
  departments,
  onAdd,
}: {
  departments: Department[];
  onAdd: (departmentId: string, name: string, parent: null) => Promise<boolean>;
}) {
  const roots = departments.filter((d) => !d.parent_department_id);
  const [name, setName] = useState("Genel Müdür"); /* i18n-stored */
  const [at, setAt] = useState(
    (roots.find((d) => d.name === "Yönetim") ?? roots[0] ?? departments[0]!).id, // i18n-stored
  );
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="framed flex flex-wrap items-end gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || saving) return;
        setSaving(true);
        void onAdd(at, name.trim(), null).then(() => setSaving(false));
      }}
    >
      <label className="flex min-w-56 flex-1 flex-col gap-1.5 text-sm font-medium">
        {t("Şirketin en üstündeki görev ne?")}
        <Input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex min-w-48 flex-col gap-1.5 text-sm font-medium">
        {t("Hangi departmanda?")}
        <Choose
          label={t("En üst görevin departmanı")}
          value={at}
          options={departments.map((d): Option => [d.id, d.name])}
          onChange={setAt}
        />
      </label>
      <Button type="submit" disabled={saving || !name.trim()}>
        {t("En üst görevi ekle")}
      </Button>
    </form>
  );
}

function Role({
  data,
  position: p,
  team,
  isHead,
  canEdit,
  onRename,
  bosses,
  onBoss,
  picker,
  menu,
}: {
  data: OrgData;
  position: Position;
  team?: string;
  isHead: boolean;
  canEdit: boolean;
  onRename: (name: string) => void;
  bosses: { value: string; label: string }[];
  onBoss: (positionId: string) => void;
  picker: ReactNode;
  menu: ReactNode;
}) {
  const manager = data.positions.find((x) => x.id === p.parent_position_id);
  const location = data.locations.find((l) => l.id === p.location_id);
  const people = holders(data, p.id);
  const staff = staffing(p.headcount, data.filled ? people.length : null);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
      <div className="min-w-48 flex-1">
        <span className="flex items-center gap-2 font-medium">
          <InlineName value={p.name} label={t("Görevin adı")} canEdit={canEdit} onSave={onRename} />
          {isHead && <Badge tone="accent">{t("Müdür")}</Badge>}
        </span>
        <span className="block text-[0.8125rem] text-foreground-muted">
          {(() => {
            const line = manager
              ? t("{name} görevine bağlı", { name: managerLabel(data, manager) })
              : t("Kimseye bağlı değil");
            return canEdit && bosses.length > 1 ? (
              <PersonPicker
                label={t("{name} kime bağlı", { name: p.name })}
                options={bosses}
                value={p.parent_position_id ?? NONE}
                onPick={onBoss}
              >
                <button
                  type="button"
                  className="rounded-[6px] text-left underline decoration-dotted underline-offset-4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {line}
                </button>
              </PersonPicker>
            ) : (
              line
            );
          })()}
          {[team && `, ${t("{name} ekibi", { name: team })}`, location && `, ${location.name}`]}
        </span>
      </div>
      {people.length === 1 && (
        <span className="text-[0.8125rem] text-foreground-muted">{people[0]!.name}</span>
      )}
      <AvatarStack people={people} max={4} size={28} />
      {staff.text && <Badge tone={staff.over ? "warning" : "neutral"}>{staff.text}</Badge>}
      {picker}
      {menu}
    </li>
  );
}

function PersonPicker({
  label,
  options,
  value,
  onPick,
  children,
}: {
  label: string;
  options: { value: string; label: string; detail?: string }[];
  value: string;
  onPick: (id: string) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild aria-label={label}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <SearchList
          label={label}
          placeholder={t("Ad ya da görev yazın")}
          options={options}
          value={value}
          onPick={(id) => {
            setOpen(false);
            onPick(id);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The name is the field: click, type, Enter. */
function InlineName({
  value,
  label,
  canEdit,
  onSave,
}: {
  value: string;
  label: string;
  canEdit: boolean;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!canEdit) return <span>{value}</span>;
  if (draft === null)
    return (
      <button
        type="button"
        title={t("Adı değiştirmek için tıklayın")}
        onClick={() => setDraft(value)}
        className="rounded-[6px] text-left [overflow-wrap:anywhere] hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {value}
      </button>
    );
  const done = () => {
    const name = draft.trim();
    setDraft(null);
    if (name && name !== value) onSave(name);
  };
  return (
    <Input
      autoFocus
      aria-label={label}
      maxLength={100}
      value={draft}
      className="h-8 max-w-xs"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") done();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

/** A button that turns into a field and stays one, so several can be typed one after another. */
function QuickAdd({
  label,
  placeholder,
  extra,
  onAdd,
  className,
}: {
  label: string;
  placeholder: string;
  extra?: ReactNode;
  onAdd: (name: string) => Promise<boolean>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <Button variant="ghost" size="sm" className={className} onClick={() => setOpen(true)}>
        <Plus />
        {label}
      </Button>
    );
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const value = name.trim();
        if (!value || busy) return;
        setBusy(true);
        // Cleared first: the next name can be typed while this one is being saved.
        setName("");
        if (!(await onAdd(value))) setName((typed) => typed || value);
        setBusy(false);
      }}
    >
      <Input
        autoFocus
        aria-label={label}
        maxLength={100}
        placeholder={placeholder}
        value={name}
        className="h-9 min-w-48 flex-1"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      />
      <Button type="submit" size="sm" disabled={busy || !name.trim()}>
        {t("Ekle")}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
        {t("Bitti")}
      </Button>
      {extra}
    </form>
  );
}
