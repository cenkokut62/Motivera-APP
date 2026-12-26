import { t } from "@motivera/ui/i18n";
import {
  type AnimatedIcon,
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  IconTile,
  Input,
  toast,
} from "@motivera/ui";
import {
  ChevronRight,
  CircleCheck,
  Ellipsis,
  Layers,
  PencilLine,
  Plus,
  Trash2,
  TriangleAlert,
  UserRound,
  UsersRound,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { Choose, type Option, Segment } from "./flow-editor/controls";
import { type NameEdit, type Removal, writeError } from "./org-dialogs";
import { departmentsBelow, holders, managerLabel, managerOptions, orgIssues } from "./org-health";
import type { Named, OrgData, Position } from "./organization";

export type Selected = { kind: "department" | "position"; id: string } | null;
const NONE = "none";
const SHOWN_PEOPLE = 6;

interface PanelProps {
  data: OrgData;
  company: Named;
  canEdit: boolean;
  selected: Selected;
  onSelect: (s: Selected) => void;
  onSaved: () => void;
  onAddDepartment: (parentId: string) => void;
  onAddPosition: (departmentId: string) => void;
  onName: (e: NameEdit) => void;
  onRemove: (r: Removal) => void;
}

/** Beside the chart: what is chosen is edited here, and without a choice what is still missing. */
export function OrgPanel(props: PanelProps) {
  const { data, selected } = props;
  const department =
    selected?.kind === "department" && data.departments.find((d) => d.id === selected.id);
  const position =
    selected?.kind === "position" && data.positions.find((p) => p.id === selected.id);
  const box = useRef<HTMLElement>(null);
  const id = selected?.id;
  // On a phone the panel is under the chart, so a choice there would seem to do nothing.
  useEffect(() => {
    if (!id || window.matchMedia("(min-width: 64rem)").matches) return;
    box.current?.scrollIntoView({ block: "start" });
  }, [id]);
  return (
    <aside
      ref={box}
      id="yapi-ayarlari"
      aria-label={department || position ? t("Seçilenin ayarları") : t("Yapının durumu")}
      className="flex min-w-0 scroll-mt-20 flex-col gap-4 overflow-y-auto rounded-card border border-border bg-surface p-4 lg:max-h-[clamp(28rem,calc(100vh-15rem),52rem)]"
    >
      {department ? (
        <DepartmentForm key={department.id} {...props} department={department} />
      ) : position ? (
        <PositionForm key={position.id} {...props} position={position} />
      ) : (
        <Overview {...props} />
      )}
    </aside>
  );
}

function Head({
  icon,
  title,
  detail,
  onDelete,
}: {
  icon: AnimatedIcon;
  title: string;
  detail: string;
  onDelete?: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <IconTile icon={icon} size="md" />
      <div className="min-w-0 flex-1">
        <h2 className="font-heading text-base leading-snug font-semibold [overflow-wrap:anywhere]">
          {title}
        </h2>
        <p className="text-[0.8125rem] text-foreground-muted">{detail}</p>
      </div>
      {onDelete && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("{name}, sil", { name: title })}
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      )}
    </div>
  );
}

function Overview({ data, company, canEdit, onSelect }: PanelProps) {
  const issues = canEdit ? orgIssues(data, company.id) : [];
  return (
    <>
      <div className="flex items-center gap-3">
        <IconTile
          icon={issues.length ? TriangleAlert : CircleCheck}
          tone={issues.length ? "warning" : "success"}
          size="md"
        />
        <div className="min-w-0">
          <h2 className="font-heading text-base leading-snug font-semibold">
            {issues.length ? t("{count} eksik var", { count: issues.length }) : t("Yapı tamam")}
          </h2>
          <p className="text-[0.8125rem] text-foreground-muted [overflow-wrap:anywhere]">
            {company.name}
          </p>
        </div>
      </div>
      {issues.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {issues.map((i) => (
            <li key={`${i.kind}-${i.id}`}>
              <button
                type="button"
                onClick={() =>
                  onSelect({
                    kind: i.kind === "head" || i.kind === "empty" ? "department" : "position",
                    id: i.id,
                  })
                }
                className="flex w-full flex-col rounded-control border border-border bg-background px-3 py-2 text-left text-sm hover:border-border-strong/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="font-medium [overflow-wrap:anywhere]">{i.title}</span>
                <span className="text-[0.8125rem] text-foreground-muted">{i.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-foreground-muted">
        {canEdit
          ? t("Bir eksiğe tıklayınca ayarı burada açılır. Her değişiklik hemen kaydedilir.")
          : t("Bir karta tıklayınca ayrıntıları burada açılır.")}
      </p>
    </>
  );
}

function DepartmentForm({
  data,
  company,
  canEdit,
  department: d,
  onSelect,
  onSaved,
  onAddDepartment,
  onAddPosition,
  onName,
  onRemove,
}: PanelProps & { department: OrgData["departments"][number] }) {
  const siblings = data.departments.filter((x) => x.organization_id === company.id);
  const below = departmentsBelow(siblings, d.id);
  const children = siblings.filter((x) => x.parent_department_id === d.id);
  const teams = data.teams.filter((t) => t.department_id === d.id);
  const positions = data.positions.filter((p) => p.department_id === d.id);
  const jobOf = new Map(data.positions.map((p) => [p.id, p]));
  const own = (positionId: string) => jobOf.get(positionId)?.department_id === d.id;
  const save = write("department", d.id, onSaved);
  const parent = siblings.find((x) => x.id === d.parent_department_id);
  const head = data.people.find((p) => p.id === d.manager_employee_id);
  return (
    <>
      <Head
        icon={Layers}
        title={d.name}
        detail={t("Departman, {name}", { name: company.name })}
        onDelete={
          canEdit ? () => onRemove({ kind: "department", id: d.id, name: d.name }) : undefined
        }
      />
      {canEdit ? (
        <>
          <TextSetting
            label={t("Departman adı")}
            value={d.name}
            check={checkName}
            onSave={(name) => save({ name })}
          />
          <PickSetting
            label={t("Hangi departmanın altında?")}
            hint={t(
              "Şemadaki yerini belirler. Onaylar bu bağlantıya değil, görevlerin yöneticisine gider.",
            )}
            value={d.parent_department_id ?? NONE}
            options={[
              [NONE, t("Doğrudan {name}", { name: company.name })],
              ...siblings
                .filter((x) => x.id !== d.id && !below.has(x.id))
                .map((x): Option => [x.id, x.name]),
            ]}
            onSave={(v) => save({ parent_department_id: v === NONE ? null : v })}
          />
          {data.people.length > 0 && (
            <PickSetting
              label={t("Müdürü kim?")}
              hint={t("Akışta onayı departman müdürü veriyorsa talep bu kişiye gider.")}
              value={d.manager_employee_id ?? NONE}
              options={[
                [NONE, t("Henüz yok")],
                // The department's own people first.
                ...[...data.people]
                  .sort((a, b) => Number(own(b.position_id)) - Number(own(a.position_id)))
                  .map((p): Option => [p.id, `${p.name}, ${jobOf.get(p.position_id)?.name ?? ""}`]),
              ]}
              onSave={(v) => save({ manager_employee_id: v === NONE ? null : v })}
            />
          )}
          <Budget departmentId={d.id} />
        </>
      ) : (
        <Facts
          rows={[
            [t("Neyin altında?"), parent?.name ?? company.name],
            [t("Müdürü"), head?.name],
          ]}
        />
      )}
      <Group
        title={t("Pozisyonlar")}
        empty={t("Henüz pozisyon yok. Personel eklemek için en az bir pozisyon gerekir.")}
        add={canEdit ? { label: t("Pozisyon ekle"), run: () => onAddPosition(d.id) } : undefined}
      >
        {positions.map((p) => (
          <Item
            key={p.id}
            icon={UserRound}
            label={p.name}
            onClick={() => onSelect({ kind: "position", id: p.id })}
          />
        ))}
      </Group>
      <Group
        title={t("Altındaki departmanlar")}
        empty={t("Bu departmanın altında departman yok.")}
        add={
          canEdit ? { label: t("Alt departman ekle"), run: () => onAddDepartment(d.id) } : undefined
        }
      >
        {children.map((x) => (
          <Item
            key={x.id}
            icon={Layers}
            label={x.name}
            onClick={() => onSelect({ kind: "department", id: x.id })}
          />
        ))}
      </Group>
      <Group
        title={t("Ekipler")}
        empty={t("Ekip yok. Kalabalık departmanları ekiplere bölebilirsiniz.")}
        add={
          canEdit
            ? {
                label: t("Ekip ekle"),
                run: () => onName({ kind: "team", parentId: d.id, name: "" }),
              }
            : undefined
        }
      >
        {teams.map((team) => (
          <li key={team.id} className="flex items-center gap-2.5 py-1 pl-2 text-sm">
            <UsersRound className="size-4 shrink-0 text-foreground-muted" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{team.name}</span>
            {canEdit && (
              <RowMenu
                label={t("{name} ekibi", { name: team.name })}
                onEdit={() => onName({ kind: "team", id: team.id, name: team.name })}
                onDelete={() => onRemove({ kind: "team", id: team.id, name: team.name })}
              />
            )}
          </li>
        ))}
      </Group>
    </>
  );
}

function PositionForm({
  data,
  company,
  canEdit,
  position: p,
  onSelect,
  onSaved,
  onRemove,
}: PanelProps & { position: Position }) {
  const [limited, setLimited] = useState(p.headcount !== null);
  const department = data.departments.find((d) => d.id === p.department_id);
  const teams = data.teams.filter((t) => t.department_id === p.department_id);
  const locations = data.locations.filter((l) => l.organization_id === company.id);
  const manager = data.positions.find((x) => x.id === p.parent_position_id);
  const people = holders(data, p.id);
  const reports = data.positions.filter((x) => x.parent_position_id === p.id);
  const open = (p.headcount ?? 0) - people.length;
  const save = write("position", p.id, onSaved);
  const nameOf = (list: Named[], id: string | null) => list.find((x) => x.id === id)?.name;
  return (
    <>
      <Head
        icon={UserRound}
        title={p.name}
        detail={t("Pozisyon, {name}", { name: company.name })}
        onDelete={
          canEdit ? () => onRemove({ kind: "position", id: p.id, name: p.name }) : undefined
        }
      />
      {department && (
        <ul>
          <Item
            icon={Layers}
            label={t("{name} departmanında", { name: department.name })}
            onClick={() => onSelect({ kind: "department", id: department.id })}
          />
        </ul>
      )}
      {canEdit ? (
        <>
          <TextSetting
            label={t("Görevin adı")}
            value={p.name}
            check={checkName}
            onSave={(name) => save({ name })}
          />
          <PickSetting
            label={t("Kime bağlı?")}
            hint={t("Bu görevdeki kişinin yöneticisi, seçtiğiniz görevdeki kişidir.")}
            value={p.parent_position_id ?? NONE}
            options={[[NONE, t("Kimseye, en üstte")], ...managerOptions(data, company.id, p.id)]}
            onSave={(v) => save({ parent_position_id: v === NONE ? null : v })}
          />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t("Kaç kişi çalışacak?")}</p>
            <Segment
              label={t("Kaç kişi çalışacak?")}
              value={limited ? "count" : "any"}
              options={[
                ["any", t("Sınır yok")],
                ["count", t("Belirli sayıda")],
              ]}
              onChange={async (v) => {
                setLimited(v === "count");
                if (v === "count" || p.headcount === null) return;
                const error = await save({ headcount: null });
                if (error) {
                  setLimited(true);
                  toast.error(error);
                }
              }}
            />
            {limited && (
              <TextSetting
                label={t("Kişi sayısı")}
                hint={t("Eksik kalan yerler açık kadro olarak görünür.")}
                numeric
                value={p.headcount ? String(p.headcount) : ""}
                check={(v) =>
                  /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000
                    ? undefined
                    : t("1 ile 10.000 arasında bir sayı yazın")
                }
                onSave={(v) => save({ headcount: Number(v) })}
              />
            )}
          </div>
          {teams.length > 0 && (
            <PickSetting
              label={t("Hangi ekipte?")}
              value={p.team_id ?? NONE}
              options={[[NONE, t("Ekip yok")], ...teams.map((t): Option => [t.id, t.name])]}
              onSave={(v) => save({ team_id: v === NONE ? null : v })}
            />
          )}
          {locations.length > 0 && (
            <PickSetting
              label={t("Nerede çalışacak?")}
              value={p.location_id ?? NONE}
              options={[[NONE, t("Belirtilmedi")], ...locations.map((l): Option => [l.id, l.name])]}
              onSave={(v) => save({ location_id: v === NONE ? null : v })}
            />
          )}
        </>
      ) : (
        <Facts
          rows={[
            [t("Kime bağlı?"), manager ? managerLabel(data, manager) : t("Kimseye, en üstte")],
            [t("Ekip"), nameOf(data.teams, p.team_id)],
            [t("Nerede?"), nameOf(data.locations, p.location_id)],
            [
              t("Planlanan"),
              p.headcount ? t("{count} kişi", { count: p.headcount }) : t("Sınır yok"),
            ],
          ]}
        />
      )}
      {data.filled && (
        <Group title={t("Bu görevde çalışanlar")} empty={t("Henüz kimse yok.")}>
          {people.slice(0, SHOWN_PEOPLE).map((x) => (
            <li key={x.id} className="flex items-center gap-2.5 py-1 pl-2 text-sm">
              <Avatar name={x.name} id={x.id} size={26} />
              <span className="truncate">{x.name}</span>
            </li>
          ))}
          {people.length > SHOWN_PEOPLE && (
            <li className="pl-2 text-sm text-foreground-muted">
              {t("ve {count} kişi daha", { count: people.length - SHOWN_PEOPLE })}
            </li>
          )}
          {people.length > 0 && open > 0 && (
            <li className="pl-2 text-sm text-foreground-muted">
              {t("{count} yer boş", { count: open })}
            </li>
          )}
          {p.headcount !== null && open < 0 && (
            <li className="pl-2 text-sm font-medium text-warning">
              {t("Planlanandan {count} kişi fazla", { count: -open })}
            </li>
          )}
        </Group>
      )}
      <Group title={t("Ona bağlı görevler")} empty={t("Bu göreve bağlı görev yok.")}>
        {reports.map((x) => (
          <Item
            key={x.id}
            icon={UserRound}
            label={x.name}
            onClick={
              // A report in another company is not on this chart.
              data.departments.find((d) => d.id === x.department_id)?.organization_id === company.id
                ? () => onSelect({ kind: "position", id: x.id })
                : undefined
            }
          />
        ))}
      </Group>
    </>
  );
}

const checkName = (v: string) => (v ? undefined : t("Adını yazın"));

/** Writes one change; gives back what to show when it is refused. */
const write =
  (kind: "department" | "position", id: string, onSaved: () => void) =>
  async (patch: Record<string, unknown>): Promise<string | undefined> => {
    const { error } = await supabase
      .from(kind === "department" ? "departments" : "positions")
      .update(patch)
      .eq("id", id);
    if (error) return writeError(kind, error);
    toast.success(t("Kaydedildi"));
    onSaved();
  };

/** Monthly expense budget; not shown until it is read, so an unread one is never overwritten. */
function Budget({ departmentId }: { departmentId: string }) {
  const { features, tenantId } = usePanel();
  const has = features.has("expense");
  const [value, setValue] = useState<string>();
  useEffect(() => {
    if (!has) return;
    let live = true;
    supabase
      .from("department_budgets")
      .select("amount")
      .eq("department_id", departmentId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (live && !error) setValue(data ? String(data.amount) : "");
      });
    return () => {
      live = false;
    };
  }, [has, departmentId]);
  if (value === undefined) return null;
  return (
    <TextSetting
      label={t("Aylık masraf bütçesi (TL)")}
      hint={t(
        "O ayın bekleyen ve onaylanan masraf talepleri bu tutarı aşarsa departman müdürü de onaylar. Boşsa sınır yoktur.",
      )}
      numeric
      value={value}
      check={(v) =>
        !v || (Number(v) > 0 && Number(v) < 1e12)
          ? undefined
          : t("0'dan büyük bir tutar yazın ya da boş bırakın")
      }
      onSave={async (v) => {
        const budgets = supabase.from("department_budgets");
        const { error } = v
          ? await budgets.upsert(
              { tenant_id: tenantId, department_id: departmentId, amount: Number(v) },
              { onConflict: "department_id,tenant_id" },
            )
          : await budgets.delete().eq("department_id", departmentId);
        if (error) return t("Bütçe kaydedilemedi. Tekrar deneyin.");
        setValue(v);
        toast.success(t("Kaydedildi"));
      }}
    />
  );
}

type Save = (value: string) => Promise<string | undefined>;

function PickSetting({
  label,
  hint,
  value,
  options,
  onSave,
}: {
  label: string;
  hint?: string;
  value: string;
  options: Option[];
  onSave: Save;
}) {
  const [now, setNow] = useState(value);
  useEffect(() => setNow(value), [value]);
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Choose
          id={p.id}
          value={now}
          options={options}
          onChange={async (v) => {
            setNow(v);
            const refused = await onSave(v);
            if (!refused) return;
            setNow(value);
            toast.error(refused);
          }}
        />
      )}
    </Field>
  );
}

/** Saved when the field is left or Enter is pressed, also when another card is chosen meanwhile. */
function TextSetting({
  label,
  hint,
  value,
  numeric,
  check,
  onSave,
}: {
  label: string;
  hint?: string;
  value: string;
  numeric?: boolean;
  check: (v: string) => string | undefined;
  onSave: Save;
}) {
  const [text, setText] = useState(value);
  const [error, setError] = useState<string>();
  const typing = useRef(false);
  const gone = useRef(false);
  const last = useRef({ text, value, check, onSave });
  useEffect(() => {
    last.current = { text, value, check, onSave };
  });
  // Someone else's change is shown, but never over what is being typed.
  useEffect(() => {
    if (!typing.current) setText(value);
  }, [value]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      const now = last.current;
      const next = now.text.trim();
      if (!typing.current || next === now.value || now.check(next)) return;
      typing.current = false;
      void now.onSave(next).then((refused) => refused && toast.error(refused));
    };
  }, []);
  async function commit() {
    if (!typing.current) return;
    typing.current = false;
    const next = text.trim();
    if (next === value) {
      setText(value);
      return setError(undefined);
    }
    const refused = check(next) ?? (await onSave(next));
    if (refused && gone.current) toast.error(refused);
    else setError(refused);
  }
  return (
    <Field label={label} hint={hint} error={error}>
      {(p) => (
        <Input
          {...p}
          maxLength={100}
          inputMode={numeric ? "decimal" : undefined}
          value={text}
          onChange={(e) => {
            typing.current = true;
            setText(e.target.value);
            setError(undefined);
          }}
          onBlur={() => void commit()}
          onKeyDown={(e) => e.key === "Enter" && void commit()}
        />
      )}
    </Field>
  );
}

function Facts({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
      {rows.map(
        ([k, v]) =>
          v && (
            <div key={k} className="contents">
              <dt className="text-foreground-muted">{k}</dt>
              <dd className="[overflow-wrap:anywhere]">{v}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Group({
  title,
  empty,
  add,
  children,
}: {
  title: string;
  empty: string;
  add?: { label: string; run: () => void };
  children: ReactNode;
}) {
  const none = Array.isArray(children) && children.flat().filter(Boolean).length === 0;
  return (
    <section className="flex flex-col gap-1.5 border-t border-border pt-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {add && (
          <Button variant="secondary" size="sm" aria-label={add.label} onClick={add.run}>
            <Plus />
            {t("Ekle")}
          </Button>
        )}
      </div>
      {none ? (
        <p className="text-[0.8125rem] text-foreground-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col">{children}</ul>
      )}
    </section>
  );
}

function Item({
  icon: Icon,
  label,
  onClick,
}: {
  icon: AnimatedIcon;
  label: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <Icon className="size-4 shrink-0 text-foreground-muted" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>
    </>
  );
  return (
    <li>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="flex min-h-9 w-full items-center gap-2.5 rounded-control px-2 py-1.5 text-left text-sm hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {inner}
          <ChevronRight aria-hidden className="size-4 shrink-0 text-foreground-muted" />
        </button>
      ) : (
        <span className="flex min-h-9 items-center gap-2.5 px-2 py-1.5 text-sm">{inner}</span>
      )}
    </li>
  );
}

export function RowMenu({
  label,
  onEdit,
  onDelete,
  children,
}: {
  label: string;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t("{label} için işlemler", { label })}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {children}
        <DropdownMenuItem onSelect={onEdit}>
          <PencilLine />
          {t("Düzenle")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" onSelect={onDelete}>
          <Trash2 />
          {t("Sil")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
