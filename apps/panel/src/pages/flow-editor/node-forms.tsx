import { t } from "@motivera/ui/i18n";
import {
  type AnimatedIcon,
  Button,
  Checkbox,
  Field,
  IconTile,
  Input,
  Switch,
  Textarea,
} from "@motivera/ui";
import { ArrowUp, Plus, Trash2 } from "@motivera/ui/icons";
import { type ReactNode, useState } from "react";
import { AtomInput, editorContext } from "./condition-editor";
import { LimitField, Num, type Option, Pick, Rows, Segment } from "./controls";
import { type ExprContext, buildAtom, describe, parseAtom, refsIn } from "./expr";
import { WAIT_EVENTS, type FlowDef, type FlowNode, omit, setLink } from "./flow-model";
import { WORK_MODE } from "../employee-form";
import { CARD_FIELDS, CHANNEL, exitsOf, titlesOf } from "./flow-text";
import {
  type AskField,
  type Lookups,
  nameFor,
  readFields,
  fieldLabel,
  SOURCE_LABEL,
  dataKeys,
  freeKey,
  leaveBasics,
  pickable,
  resolveFacts,
} from "./flow-values";
import type { FormDef } from "./form-model";
import {
  CalcDialog,
  type Check,
  CheckDialog,
  ConditionDialog,
  type StepContext,
} from "./rule-dialogs";
import { SOURCE_ICON } from "./step-icons";

type Obj = Record<string, unknown>;
export interface NodeFormProps {
  def: FlowDef;
  id: string;
  /** Takes the whole flow: a rule may need a step that collects what it looks at. */
  onDef: (d: FlowDef) => void;
  names: ExprContext;
  lookups: Lookups;
}

const KINDS: Option[] = [
  ["manager", t("Talep edenin yöneticisi")],
  ["top_manager", t("En üst yönetici")],
  ["department_head", t("Departman müdürü")],
  ["role", t("Bir roldeki herkes")],
  ["position", t("Belirli bir pozisyon")],
  ["person", t("Belirli bir kişi")],
];
const NONE = "none";

const withNode = (def: FlowDef, id: string, node: FlowNode): FlowDef => ({
  ...def,
  nodes: { ...def.nodes, [id]: node },
});

/** Settings of one step, in the words of the person who sets it up (doc §8.4). */
export function NodeForm(props: NodeFormProps) {
  const { def, id, onDef } = props;
  const node = def.nodes[id]!;
  const set = (patch: Obj) => onDef(withNode(def, id, { ...node, ...patch } as FlowNode));
  const p = { ...props, node, n: node as Obj, set };
  return (
    <>
      {node.type === "compute" && <ComputeForm {...p} />}
      {node.type === "condition" && <BranchForm {...p} />}
      {node.type === "wait" && <WaitForm {...p} />}
      {node.type === "notify" && <NotifyForm {...p} />}
      {node.type === "read" && <ReadForm {...p} />}
      {node.type === "approval" && <ApprovalForm {...p} />}
      {(node.type === "task" || node.type === "ask") && <TaskForm {...p} />}
      {node.type === "update" && <UpdateForm {...p} />}
      {node.type === "subflow" && <SubflowForm {...p} />}
      {node.type === "webhook" && <WebhookForm {...p} />}
      {node.type === "document" && <DocumentForm {...p} />}
      {node.type === "rules" && <RulesForm {...p} />}
      {node.type === "end" && <EndForm {...p} />}
      <Exits {...p} />
    </>
  );
}
type FormProps = NodeFormProps & { node: FlowNode; n: Obj; set: (patch: Obj) => void };

/** A saved rule as a sentence: a click opens it. */
function SentenceCard({
  title,
  text,
  note,
  onOpen,
  onRemove,
  extra,
}: {
  title?: string;
  text: string;
  note?: string;
  onOpen: () => void;
  onRemove: () => void;
  extra?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-1 rounded-card border border-border bg-background p-1.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-[8px] px-2 py-1.5 text-left hover:bg-surface-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {title && <span className="text-sm font-medium">{title}</span>}
        <span className={title ? "text-[0.8125rem] text-foreground-muted" : "text-sm"}>{text}</span>
        {note && <span className="text-xs text-foreground-muted">{note}</span>}
      </button>
      {extra}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${title ?? text}: sil`}
        onClick={onRemove}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

function AddButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button type="button" variant="secondary" size="sm" className="self-start" onClick={onClick}>
      <Plus />
      {children}
    </Button>
  );
}

function RulesForm({ def, id, onDef, names, lookups, n, set }: FormProps) {
  const checks = (n.checks as Check[] | undefined) ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const step: StepContext = { def, id, names, lookups };
  const exempt = typeof n.exception === "string";
  function save(i: number, c: Omit<Check, "id">) {
    const r = resolveFacts(def, id, c.ok);
    const node = r.def.nodes[id]!;
    let k = checks.length + 1;
    while (checks.some((x) => x.id === `S-${k}`)) k++;
    const old = checks[i];
    // "detail" is the value the employee sees beside the rule; it only fits the condition it was written for.
    const kept =
      old && JSON.stringify(old.ok) === JSON.stringify(r.expr) ? { detail: old.detail } : {};
    const next: Check = {
      id: old?.id ?? `S-${k}`,
      ...c,
      ok: r.expr,
      ...(kept.detail === undefined ? {} : kept),
    };
    const list = i < checks.length ? checks.map((x, j) => (j === i ? next : x)) : [...checks, next];
    onDef(withNode(r.def, id, { ...node, checks: list }));
    setOpen(null);
  }
  return (
    <>
      <p className="text-sm text-foreground-muted">
        {t("Talep, aşağıdaki şartların hepsi sağlanıyorsa devam eder.")}
      </p>
      <ul className="flex flex-col gap-2">
        {checks.map((c, i) => (
          <SentenceCard
            key={c.id}
            title={c.label || t("Adsız şart")}
            text={describe(c.ok, names)}
            note={c.exception && exempt ? t("İstisna istenebilir") : undefined}
            onOpen={() => setOpen(i)}
            onRemove={() => set({ checks: checks.filter((_, j) => j !== i) })}
          />
        ))}
      </ul>
      <AddButton onClick={() => setOpen(checks.length)}>{t("Şart ekle")}</AddButton>
      {exempt && (
        <Num
          label={t("İstisna isteme süresi (saat)")}
          hint={t("Çalışan bu sürede istisna istemezse talep reddedilir. Boşsa 48 saat.")}
          min={1}
          max={720}
          value={n.wait_hours}
          onChange={(v) => set({ wait_hours: v })}
        />
      )}
      {open !== null && (
        <CheckDialog
          key={open}
          value={checks[open]}
          step={step}
          canExempt={exempt}
          onSave={(c) => save(open, c)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function BranchForm({ def, id, onDef, names, lookups, n, set }: FormProps) {
  const branches = (n.branches as { when: unknown; next?: string }[] | undefined) ?? [];
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <p className="text-sm text-foreground-muted">
        {t("Durumlara yukarıdan aşağıya bakılır; ilk uyan yol izlenir.")}
      </p>
      <ol className="flex flex-col gap-2">
        {branches.map((b, i) => (
          <SentenceCard
            key={i}
            title={t("{n}. durum", { n: i + 1 })}
            text={b.when === true ? t("Henüz seçilmedi") : describe(b.when, names)}
            onOpen={() => setOpen(i)}
            onRemove={() => set({ branches: branches.filter((_, j) => j !== i) })}
            extra={
              i > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("{n}. durumu yukarı taşı", { n: i + 1 })}
                  onClick={() => {
                    const l = [...branches];
                    [l[i - 1], l[i]] = [l[i]!, l[i - 1]!];
                    set({ branches: l });
                  }}
                >
                  <ArrowUp />
                </Button>
              )
            }
          />
        ))}
      </ol>
      <AddButton onClick={() => setOpen(branches.length)}>{t("Durum ekle")}</AddButton>
      {open !== null && (
        <ConditionDialog
          key={open}
          title={t("{n}. durum", { n: open + 1 })}
          description={t("Talep bu duruma uyuyorsa bu yoldan ilerler.")}
          value={branches[open]?.when === true ? undefined : branches[open]?.when}
          step={{ def, id, names, lookups }}
          onClose={() => setOpen(null)}
          onSave={(x) => {
            const r = resolveFacts(def, id, x);
            const b = { ...branches[open], when: r.expr };
            // A new case first goes where the rest goes, so nothing is left unconnected.
            if (!b.next && typeof n.else === "string") b.next = n.else;
            const list =
              open < branches.length
                ? branches.map((y, j) => (j === open ? b : y))
                : [...branches, b];
            onDef(withNode(r.def, id, { ...r.def.nodes[id]!, branches: list }));
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function ComputeForm({ def, id, onDef, names, lookups, n, set }: FormProps) {
  const assign = (n.assign as Obj | undefined) ?? {};
  const [open, setOpen] = useState<string | null>(null);
  const given = def.editor?.names ?? {};
  return (
    <>
      <ul className="flex flex-col gap-2">
        {Object.entries(assign).map(([k, x]) => (
          <SentenceCard
            key={k}
            title={given[`vars.${k}`]}
            text={describe(x, names)}
            onOpen={() => setOpen(k)}
            onRemove={() => set({ assign: omit(assign, k) })}
          />
        ))}
      </ul>
      <AddButton onClick={() => setOpen("")}>{t("Hesap ekle")}</AddButton>
      {open !== null && (
        <CalcDialog
          key={open}
          value={open ? assign[open] : undefined}
          name={(open && given[`vars.${open}`]) || ""}
          step={{ def, id, names, lookups }}
          onClose={() => setOpen(null)}
          onSave={(x, name) => {
            const r = resolveFacts(def, id, x);
            const key = open || freeKey(r.def, "hesap");
            const next = withNode(r.def, id, {
              ...r.def.nodes[id]!,
              assign: { ...assign, [key]: r.expr },
            });
            onDef(rename(next, `vars.${key}`, name));
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

/** Keeps a name people typed; an empty one goes back to the derived name. */
export function rename(def: FlowDef, ref: string, name: string): FlowDef {
  const names = omit(def.editor?.names ?? {}, ref) as Record<string, string>;
  if (name.trim()) names[ref] = name;
  if (!def.editor && !name.trim()) return def;
  return { ...def, editor: { positions: {}, ...def.editor, names } };
}

function WaitForm({ def, id, onDef, names, lookups, node, n, set }: FormProps) {
  const until = "until" in n;
  const event = typeof n.event === "string" ? n.event : undefined;
  const seconds = n.seconds;
  const days = typeof seconds === "number" && seconds >= 86400 && seconds % 86400 === 0;
  const [unit, setUnit] = useState(days ? "day" : "hour");
  const size = unit === "day" ? 86400 : 3600;
  return (
    <>
      <Segment
        label={t("Ne kadar beklensin")}
        value={event ? "event" : until ? "until" : "seconds"}
        options={[
          ["seconds", t("Bir süre")],
          ["until", t("Bir tarihe kadar")],
          ["event", t("Bir olaya kadar")],
        ]}
        onChange={(k) =>
          onDef(
            withNode(def, id, {
              ...(omit(node, "seconds", "until", "event") as FlowNode),
              ...(k === "seconds"
                ? { seconds: 86400 }
                : k === "until"
                  ? { until: { op: "today" } }
                  : { event: "assets_returned" }),
            }),
          )
        }
      />
      {event ? (
        <Pick
          label={t("Hangi olay")}
          value={event}
          options={Object.entries(WAIT_EVENTS)}
          onChange={(e) => set({ event: e })}
        />
      ) : until ? (
        <AtomInput
          label={t("Beklenecek tarih")}
          kind="date"
          value={parseAtom(n.until)}
          env={editorContext(names, pickable(def, id, names, lookups))}
          onChange={(a) => {
            const r = resolveFacts(def, id, buildAtom(a));
            onDef(withNode(r.def, id, { ...r.def.nodes[id]!, until: r.expr }));
          }}
        />
      ) : typeof seconds === "object" && seconds !== null ? (
        <p className="text-sm">{describe(seconds, names)}</p>
      ) : (
        <div className="flex items-end gap-2">
          <Num
            label={t("Süre")}
            min={1}
            value={typeof seconds === "number" ? seconds / size : undefined}
            onChange={(v) => set({ seconds: (v ?? 1) * size })}
          />
          <Segment
            label={t("Birim")}
            value={unit}
            options={[
              ["hour", t("saat")],
              ["day", t("gün")],
            ]}
            onChange={(u) => {
              setUnit(u);
              if (typeof seconds === "number")
                set({
                  seconds: Math.max(1, Math.round(seconds / size)) * (u === "day" ? 86400 : 3600),
                });
            }}
          />
        </div>
      )}
    </>
  );
}

function ReadForm({ def, id, names, lookups, n, set, onDef, node }: FormProps) {
  const source = String(n.source);
  const fields = (n.fields as Record<string, string> | undefined) ?? {};
  const prefix = source === "salary" ? "secret" : "vars";
  const [open, setOpen] = useState<"half" | "group" | null>(null);
  const others = Object.fromEntries(Object.entries(def.nodes).filter(([k]) => k !== id));
  const used = refsIn(others);
  const isUsed = (key: string) => used.has(`${prefix}.${key}`);
  const ranges = ((def.form as FormDef | undefined)?.fields ?? []).filter(
    (f) => f.type === "date_range",
  );
  const free = (s: string) =>
    !lookups.closed.includes(s) &&
    (s !== "leave" || ranges.length > 0) &&
    (s !== "custom" || Object.keys(readFields(lookups).custom!).length > 0) &&
    (s !== "expense" ||
      ((def.form as FormDef | undefined)?.fields ?? []).some((f) => f.type === "expense_lines"));

  function toggle(field: string, on: boolean) {
    const key = Object.keys(fields).find((k) => fields[k] === field);
    if (on && !key) set({ fields: { ...fields, [freeKey(def, nameFor(source, field))]: field } });
    if (!on && key) set({ fields: omit(fields, key) });
  }
  return (
    <>
      <div role="radiogroup" aria-label={t("Nereye bakılsın")} className="grid grid-cols-2 gap-2">
        {Object.keys(readFields(lookups))
          .filter((s) => s === source || free(s))
          .map((s) => (
            <SourceCard
              key={s}
              icon={SOURCE_ICON[s]!}
              label={SOURCE_LABEL[s]!}
              on={s === source}
              // Another source would leave the steps that use these values empty-handed.
              disabled={s !== source && Object.keys(fields).some(isUsed)}
              onPick={() => {
                const blank: FlowNode = { type: "read", source: s, fields: {}, next: node.next };
                if (s === "discipline") blank.since_months = 12;
                if (s === "runs") Object.assign(blank, { since_days: 365, outcome: "approved" });
                if (s === "leave") Object.assign(blank, leaveBasics(def, blank, ranges[0]?.key));
                onDef(withNode(def, id, blank));
              }}
            />
          ))}
      </div>
      {source === "discipline" && (
        <LimitField
          label={t("Ne kadar geriye bakılsın")}
          unit={t("ay", undefined, "unit")}
          ctx={names}
          value={n.since_months}
          onChange={(v) => set({ since_months: v })}
        />
      )}
      {source === "runs" && (
        <>
          <LimitField
            label={t("Ne kadar geriye bakılsın")}
            unit={t("gün")}
            none={t("Hepsi")}
            ctx={names}
            value={n.since_days}
            onChange={(v) => set({ since_days: v })}
          />
          <Pick
            label={t("Hangi talepler sayılsın")}
            value={String(n.outcome ?? NONE)}
            options={[
              [NONE, t("Tüm talepler")],
              ["approved", t("Onaylananlar")],
              ["rejected", t("Reddedilenler")],
            ]}
            onChange={(v) => set({ outcome: v === NONE ? undefined : v })}
          />
        </>
      )}
      {source === "leave" && (
        <>
          <Pick
            label={t("Hangi tarihler sayılsın")}
            value={(n.range as { var?: string } | undefined)?.var ?? ""}
            options={ranges.map((f): Option => [`input.${f.key}`, f.label])}
            onChange={(v) => set({ range: { var: v } })}
          />
          {(["half", "group"] as const).map((k) => (
            <div key={k} className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">
                {k === "half" ? t("Yarım gün sayılsın") : t("Birlikte sayılacak talepler")}
              </span>
              {n[k] === undefined ? (
                <AddButton onClick={() => setOpen(k)}>{t("Durum seç")}</AddButton>
              ) : (
                <ul>
                  <SentenceCard
                    text={describe(n[k], names)}
                    onOpen={() => setOpen(k)}
                    onRemove={() => onDef(withNode(def, id, omit(node, k) as FlowNode))}
                  />
                </ul>
              )}
            </div>
          ))}
          {n.start !== undefined && n.end !== undefined && (
            <p className="text-sm text-foreground-muted">
              {t("Saatlik izin: {from} ile {to} arası sayılır.", {
                from: describe(n.start, names),
                to: describe(n.end, names),
              })}
            </p>
          )}
        </>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1.5 text-sm font-medium">{t("Alınacak bilgiler")}</legend>
        {Object.entries(readFields(lookups)[source] ?? {}).map(([field, info]) => {
          const key = Object.keys(fields).find((k) => fields[k] === field);
          const hourly = field === "hours" || field === "month_hours";
          if (!key && (info.hidden || hourly)) return null;
          const locked =
            key !== undefined &&
            (isUsed(key) || (source === "leave" && (field === "days" || hourly)));
          return (
            <label
              key={field}
              className="flex items-center gap-2.5 rounded-control px-1.5 py-1.5 text-sm hover:bg-surface-muted/60"
            >
              <Checkbox
                checked={key !== undefined}
                disabled={locked}
                onCheckedChange={(c) => toggle(field, c === true)}
              />
              <span className="flex-1">
                {source === "custom" ? info.label : fieldLabel(info.label)}
              </span>
              {locked && <span className="text-xs text-foreground-muted">{t("Kullanılıyor")}</span>}
            </label>
          );
        })}
      </fieldset>
      {open && (
        <ConditionDialog
          title={
            open === "half"
              ? t("Ne zaman yarım gün sayılsın?")
              : t("Hangi talepler birlikte sayılsın?")
          }
          description={
            open === "half"
              ? t("Bu durumda istenen süre yarım gün olarak hesaplanır.")
              : t("Ay içindeki toplam hesaplanırken bu duruma uyan talepler toplanır.")
          }
          value={n[open]}
          step={{
            def,
            id,
            names,
            lookups: { ...lookups, closed: Object.keys(readFields(lookups)) },
          }}
          onClose={() => setOpen(null)}
          onSave={(x) => {
            set({ [open]: x });
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function SourceCard({
  icon,
  label,
  on,
  disabled,
  onPick,
}: {
  icon: AnimatedIcon;
  label: string;
  on: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <label
      className={`flex items-center gap-2 rounded-card border p-2 text-[0.8125rem] has-focus-visible:ring-2 has-focus-visible:ring-ring ${
        on ? "border-foreground bg-background font-medium" : "border-border"
      } ${disabled ? "opacity-45" : "cursor-pointer hover:border-border-strong/60"}`}
    >
      <input
        type="radio"
        name="read-source"
        className="sr-only"
        checked={on}
        disabled={disabled}
        onChange={onPick}
      />
      <IconTile icon={icon} />
      {label}
    </label>
  );
}

/** Who: a relation to the requester, a role, a position or one person. */
function PeopleRows({
  items,
  kinds,
  ask,
  add,
  lookups,
  onChange,
}: {
  items: Obj[];
  kinds: Option[];
  ask: string;
  add: string;
  lookups: Lookups;
  onChange: (l: Obj[]) => void;
}) {
  const lists: Record<string, { id: string; name: string }[]> = {
    role: lookups.roles,
    position: lookups.positions,
    person: lookups.people,
  };
  return (
    <Rows items={items} blank={{ kind: kinds[0]![0] } as Obj} add={add} onChange={onChange}>
      {(a, put) => (
        <>
          <Pick
            label={ask}
            value={String(a.kind)}
            options={kinds}
            onChange={(kind) => put({ kind })}
          />
          {lists[String(a.kind)] && (
            <Pick
              label={
                a.kind === "role" ? t("Rol") : a.kind === "position" ? t("Pozisyon") : t("Kişi")
              }
              value={String(a.id ?? "")}
              options={lists[String(a.kind)]!.map((x) => [x.id, x.name])}
              onChange={(v) => put({ ...a, id: v })}
            />
          )}
        </>
      )}
    </Rows>
  );
}

/** Who hears about it, and the firm's own words. Steps from before this form have no recipients and are only shown. */
function NotifyForm({ lookups, n, set }: FormProps) {
  if (n.channel !== "app")
    return (
      <p className="text-sm text-foreground-muted">
        {t(
          "Kanal: {channel}. Bu eski bir bildirim adımı; silip yerine yenisini ekleyebilirsiniz.",
          {
            channel: CHANNEL[String(n.channel)] ?? t("seçilmemiş"),
          },
        )}
      </p>
    );
  return (
    <>
      <PeopleRows
        items={(n.recipients as Obj[] | undefined) ?? []}
        kinds={[["subject", t("Talep eden kişi")], ...KINDS]}
        ask={t("Kime gitsin")}
        add={t("Alıcı ekle")}
        lookups={lookups}
        onChange={(recipients) => set({ recipients })}
      />
      <Field label={t("Başlık")}>
        {(p) => (
          <Input
            {...p}
            maxLength={80}
            placeholder={t("Örnek: Avansınız cuma günü yatacak")}
            value={String(n.title ?? "")}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      <Field
        label={t("Mesaj (isteğe bağlı)")}
        hint={t("Uygulamada okunur. Telefonun kilit ekranında yalnızca talep türünün adı görünür.")}
      >
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={300}
            value={String(n.text ?? "")}
            onChange={(e) => set({ text: e.target.value })}
          />
        )}
      </Field>
      <p className="text-[0.8125rem] text-foreground-muted">
        {t("Onay istekleri ve talebin sonucu zaten kendiliğinden bildirilir.")}
      </p>
    </>
  );
}

function ApprovalForm({ def, id, onDef, lookups, node, n, set }: FormProps) {
  const approvers = (n.approvers as Obj[] | undefined) ?? [];
  const sla = n.sla as { hours: number | { param: string }; mode?: string } | undefined;
  return (
    <>
      <PeopleRows
        items={approvers}
        kinds={KINDS}
        ask={t("Kim onaylasın")}
        add={t("Onaylayan ekle")}
        lookups={lookups}
        onChange={(l) => set({ approvers: l })}
      />
      {(approvers.length > 1 || approvers.some((a) => a.kind === "role")) && (
        <Segment
          label={t("Kaç kişinin onayı gerekli")}
          value={String(n.quorum ?? "any")}
          options={[
            ["any", t("Birinin onayı yeterli")],
            ["all", t("Hepsi onaylamalı")],
          ]}
          onChange={(quorum) => set({ quorum })}
        />
      )}
      <label className="flex items-center gap-2.5 text-sm font-medium">
        <Switch
          checked={sla !== undefined}
          onCheckedChange={(on) =>
            onDef(
              withNode(def, id, {
                ...(omit(node, "sla", "on_timeout", "timeout_role", "repeat_hours") as FlowNode),
                ...(on ? { sla: { hours: 48, mode: "business" }, on_timeout: "escalate" } : {}),
              }),
            )
          }
        />
        {t("Yanıt için süre tanı")}
      </label>
      {sla && (
        <>
          <div className="flex items-end gap-2">
            <Num
              label={t("Süre")}
              min={1}
              max={2160}
              value={sla.hours}
              hint={
                typeof sla.hours === "object"
                  ? t(
                      "Süre şu an yönetmelikten geliyor. Sayı yazarsanız bu adım sabit süre kullanır.",
                    )
                  : undefined
              }
              onChange={(h) => set({ sla: { ...sla, hours: h ?? 1 } })}
            />
            <Segment
              label={t("Süre nasıl sayılsın")}
              value={sla.mode ?? "business"}
              options={[
                ["business", t("iş saati")],
                ["calendar", t("saat")],
              ]}
              onChange={(mode) => set({ sla: { ...sla, mode } })}
            />
          </div>
          <Pick
            label={t("Süre dolarsa")}
            value={String(n.on_timeout ?? "escalate")}
            options={[
              ["escalate", t("Bir üst yöneticiye geçsin")],
              ["role", t("Bir role geçsin")],
              ["remind", t("Yalnızca hatırlatılsın")],
              ["approve", t("Kendiliğinden onaylansın")],
              ["reject", t("Kendiliğinden reddedilsin")],
            ]}
            onChange={(on_timeout) =>
              onDef(
                withNode(def, id, {
                  ...(omit(node, "timeout_role", "repeat_hours") as FlowNode),
                  on_timeout,
                }),
              )
            }
          />
          {n.on_timeout === "role" && (
            <Pick
              label={t("Hangi role")}
              value={String(n.timeout_role ?? "")}
              options={lookups.roles.map((r): [string, string] => [r.id, r.name])}
              onChange={(timeout_role) => set({ timeout_role })}
            />
          )}
          {n.on_timeout === "remind" && (
            <Num
              label={t("Tekrar aralığı (saat; boşsa bir kez, doluysa en çok 10 kez)")}
              min={1}
              max={720}
              value={n.repeat_hours as number | undefined}
              onChange={(h) =>
                h === undefined
                  ? onDef(withNode(def, id, omit(node, "repeat_hours") as FlowNode))
                  : set({ repeat_hours: h })
              }
            />
          )}
        </>
      )}
    </>
  );
}

function TaskForm({ lookups, node, n, set, def }: FormProps) {
  const sla = (n.sla as { hours: number; mode?: string } | undefined) ?? { hours: 48 };
  const fields = (n.fields as AskField[] | undefined) ?? [];
  const ask = node.type === "ask";
  return (
    <>
      <PeopleRows
        items={(n.assignee as Obj[] | undefined) ?? []}
        kinds={[["subject", t("Akışın ilgili olduğu kişi")], ...KINDS]}
        ask={ask ? t("Kimden istensin") : t("Kim yapsın")}
        add={t("Kişi ekle")}
        lookups={lookups}
        onChange={(assignee) => set({ assignee })}
      />
      <p className="text-[0.8125rem] text-foreground-muted">
        {t(
          "Birden fazla kişi seçerseniz ilk yanıtlayan adımı tamamlar. Yanıtlar panelde Onaylar sayfasından verilir; mobil uygulamada henüz bu ekran yok, paneli olmayan çalışan yanıtlayamaz.",
        )}
      </p>
      <Field label={t("Başlık")}>
        {(p) => (
          <Input
            {...p}
            maxLength={80}
            placeholder={
              ask ? t("Örnek: Yeni adres bilginiz") : t("Örnek: Giriş kartını teslim edin")
            }
            value={String(n.title ?? "")}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      <Field label={t("Açıklama (isteğe bağlı)", undefined, "task")}>
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={300}
            value={String(n.note ?? "")}
            onChange={(e) => set({ note: e.target.value })}
          />
        )}
      </Field>
      {ask && (
        <Rows
          items={fields as unknown as Obj[]}
          blank={
            {
              key: freeKey(def, "cevap"),
              label: "",
              type: "text",
              required: true,
            } as Obj
          }
          add={t("Soru ekle")}
          onChange={(l) => set({ fields: l })}
        >
          {(f, put) => (
            <>
              <Field label={t("Soru")}>
                {(p) => (
                  <Input
                    {...p}
                    maxLength={80}
                    value={String(f.label ?? "")}
                    onChange={(e) => put({ ...f, label: e.target.value })}
                  />
                )}
              </Field>
              <Pick
                label={t("Yanıt türü")}
                value={String(f.type)}
                options={[
                  ["text", t("Yazı")],
                  ["number", t("Sayı")],
                  ["date", t("Tarih")],
                  ["bool", t("Evet / Hayır")],
                ]}
                onChange={(type) => put({ ...f, type })}
              />
              <label className="flex items-center gap-2.5 text-sm">
                <Switch
                  checked={f.required === true}
                  onCheckedChange={(required) => put({ ...f, required })}
                />
                {t("Zorunlu")}
              </label>
            </>
          )}
        </Rows>
      )}
      <div className="flex items-end gap-2">
        <Num
          label={t("Süre")}
          min={1}
          max={2160}
          value={sla.hours}
          onChange={(h) => set({ sla: { ...sla, hours: h ?? 1 } })}
        />
        <Segment
          label={t("Süre nasıl sayılsın")}
          value={sla.mode ?? "business"}
          options={[
            ["business", t("iş saati")],
            ["calendar", t("saat")],
          ]}
          onChange={(mode) => set({ sla: { ...sla, mode } })}
        />
      </div>
      <p className="text-[0.8125rem] text-foreground-muted">
        {t("Sürenin yarısında hatırlatılır, süre dolunca üst yöneticiye geçer.")}
      </p>
    </>
  );
}

const CARD_OPTIONS: Record<string, [string, string][]> = {
  work_mode: Object.entries(WORK_MODE),
  status: [
    ["active", t("Aktif")],
    ["on_leave", t("İzinde")],
    ["leaving", t("Ayrılacak")],
  ],
};

function UpdateForm({ def, id, onDef, names, lookups, node, n }: FormProps) {
  const values = (n.set as Obj | undefined) ?? {};
  const put = (base: FlowDef, next: Obj) =>
    onDef(withNode(base, id, { ...(base.nodes[id] ?? node), set: next }));
  const choices: Record<string, [string, string][]> = {
    ...CARD_OPTIONS,
    position_id: lookups.positions.map((x) => [x.id, x.name]),
    manager_employee_id: lookups.people.map((x) => [x.id, x.name]),
  };
  return (
    <>
      <p className="text-sm text-foreground-muted">
        {t(
          "Açtığınız alanlar bu adımda karta yazılır. Ücret, banka ve kimlik bilgileri akışla değiştirilemez.",
        )}
      </p>
      {Object.entries(CARD_FIELDS).map(([key, label]) => {
        const on = key in values;
        const date = key.endsWith("_date");
        return (
          <div key={key} className="flex flex-col gap-2">
            <label className="flex items-center gap-2.5 text-sm font-medium">
              <Switch
                checked={on}
                onCheckedChange={(v) =>
                  put(def, v ? { ...values, [key]: "" } : (omit(values, key) as Obj))
                }
              />
              {label}
            </label>
            {on &&
              (date ? (
                <AtomInput
                  label={t("Yeni değer: {field}", { field: label })}
                  kind="date"
                  value={parseAtom(values[key])}
                  env={editorContext(names, pickable(def, id, names, lookups))}
                  onChange={(a) => {
                    const r = resolveFacts(def, id, buildAtom(a));
                    put(r.def, { ...values, [key]: r.expr });
                  }}
                />
              ) : choices[key] ? (
                <Pick
                  label={t("Yeni değer: {field}", { field: label })}
                  value={String(values[key] ?? "")}
                  options={choices[key]}
                  placeholder={t("Seçin")}
                  onChange={(v) => put(def, { ...values, [key]: v })}
                />
              ) : (
                <Field label={t("Yeni değer: {field}", { field: label })}>
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={100}
                      value={String(values[key] ?? "")}
                      onChange={(e) => put(def, { ...values, [key]: e.target.value })}
                    />
                  )}
                </Field>
              ))}
          </div>
        );
      })}
    </>
  );
}

function SubflowForm({ lookups, n, set }: FormProps) {
  const flows = lookups.flows ?? [];
  if (!flows.length)
    return (
      <p className="text-sm text-foreground-muted">
        {t(
          "Çalıştırılabilecek akış yok. Önce “Yetkili elle başlatınca” ayarlı bir akış yayınlayın.",
        )}
      </p>
    );
  return (
    <>
      <Pick
        label={t("Hangi akış")}
        value={String(n.flow_id ?? "")}
        options={flows.map((f) => [f.id, f.name])}
        placeholder={t("Akış seçin")}
        onChange={(flow_id) => set({ flow_id })}
      />
      <p className="text-[0.8125rem] text-foreground-muted">
        {t("Aynı çalışan için başlar. Bu akış o bitene kadar bekler; o durursa bu da durur.")}
      </p>
    </>
  );
}

function WebhookForm({ def, lookups, n, set }: FormProps) {
  const endpoints = lookups.endpoints ?? [];
  const chosen = (n.fields as string[] | undefined) ?? [];
  if (!endpoints.length)
    return (
      <p className="text-sm text-foreground-muted">
        {t("Henüz adres yok. Firma sahibi, Akışlar sayfasındaki “Webhook adresleri”nden ekler.")}
      </p>
    );
  return (
    <>
      <Pick
        label={t("Nereye gönderilsin")}
        value={String(n.endpoint_id ?? "")}
        options={endpoints.map((e) => [e.id, e.name])}
        placeholder={t("Adres seçin")}
        onChange={(endpoint_id) => set({ endpoint_id })}
      />
      <p className="text-[0.8125rem] text-foreground-muted">
        {t(
          "Yalnızca işaretledikleriniz gider. Ücret, banka, kimlik ve sağlık bilgisi gönderilemez.",
        )}
      </p>
      {[
        ...dataKeys(def),
        // Chosen earlier, gone since: shown so it can be unticked.
        ...chosen
          .filter((k) => !dataKeys(def).some(([key]) => key === k))
          .map((k): [string, string] => [k, t("Silinmiş bilgi")]),
      ].map(([key, label]) => (
        <label key={key} className="flex items-center gap-2.5 text-sm">
          <Checkbox
            checked={chosen.includes(key)}
            onCheckedChange={(on) =>
              set({ fields: on === true ? [...chosen, key] : chosen.filter((k) => k !== key) })
            }
          />
          {label}
        </label>
      ))}
    </>
  );
}

function DocumentForm({ def, n, set }: FormProps) {
  const text = String(n.text ?? "");
  return (
    <>
      <Field label={t("Belgenin başlığı")}>
        {(p) => (
          <Input
            {...p}
            maxLength={120}
            placeholder={t("Çalışma Belgesi")}
            value={String(n.title ?? "")}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      <Field
        label={t("Metin")}
        hint={t("Süslü parantezli yerler, belge yapılırken gerçek bilgiyle dolar.")}
      >
        {(p) => (
          <Textarea
            {...p}
            rows={10}
            maxLength={4000}
            placeholder={t(
              "{ad_soyad}, {ise_giris} tarihinden bu yana şirketimizde {unvan} olarak çalışmaktadır.",
            )}
            value={text}
            onChange={(e) => set({ text: e.target.value })}
          />
        )}
      </Field>
      <div className="flex flex-col gap-1.5">
        <p className="text-[0.8125rem] text-foreground-muted">{t("Metne bilgi ekleyin")}</p>
        <div className="flex flex-wrap gap-1.5">
          {dataKeys(def).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                set({ text: `${text}${text && !/\s$/.test(text) ? " " : ""}{${key}}` })
              }
            >
              <Plus />
              {label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-[0.8125rem] text-foreground-muted">
        {t(
          "PDF çalışanın kartındaki belgelere eklenir, çalışan da görür. Akış, belge hazır olunca devam eder.",
        )}
      </p>
    </>
  );
}

function EndForm({ def, id, onDef, lookups, node, n }: FormProps) {
  const range = ((def.form as FormDef | undefined)?.fields ?? []).some(
    (f) => f.type === "date_range",
  );
  const effect = n.effect as { leave_use?: unknown; advance?: unknown } | undefined;
  const uses = effect?.leave_use !== undefined;
  const fields = (def.form as FormDef | undefined)?.fields ?? [];
  const money = fields.find((f) => f.type === "money");
  const numbers = fields.filter((f) => f.type === "number");
  const advances = effect?.advance !== undefined;
  const dates = fields.filter((f) => f.type === "date");
  const advance = effect?.advance as
    { kind?: string; return_on?: { var?: string }; installments?: { var?: string } } | undefined;
  const kind =
    advance?.kind === "travel" || advance?.kind === "emergency" ? advance.kind : "salary";
  const parts = advance?.installments?.var?.slice("input.".length);
  // Builds the effect anew: a travel advance counts its days from a date field, a salary one has installments.
  const setAdvance = (
    next: string,
    date = dates[0]?.key,
    count: string | undefined = parts ?? numbers.find((f) => f.key === "taksit")?.key,
  ) =>
    onDef(
      withNode(def, id, {
        ...node,
        effect: {
          advance: {
            amount: { var: `input.${money!.key}` },
            ...(next === "travel"
              ? { kind: "travel", return_on: { var: `input.${date}` } }
              : {
                  ...(next === "emergency" && { kind: "emergency" }),
                  ...(count && { installments: { var: `input.${count}` } }),
                }),
          },
        },
      }),
    );
  return (
    <>
      <Segment
        label={t("Talebin sonucu")}
        value={String(n.outcome)}
        options={[
          ["approved", t("Onaylandı")],
          ["rejected", t("Reddedildi")],
          ["completed", t("Tamamlandı")],
        ]}
        onChange={(outcome) => {
          const base = outcome === "approved" ? node : (omit(node, "effect") as FlowNode);
          onDef(withNode(def, id, { ...base, outcome }));
        }}
      />
      {n.outcome === "approved" && (uses || (range && !lookups.closed.includes("leave"))) && (
        <label className="flex items-start gap-2.5 text-sm">
          <Switch
            className="mt-0.5"
            checked={uses}
            onCheckedChange={(on) => {
              if (!on) return onDef(withNode(def, id, omit(node, "effect") as FlowNode));
              const r = resolveFacts(def, id, { var: "fact:leave.days" });
              onDef(
                withNode(r.def, id, {
                  ...r.def.nodes[id]!,
                  effect: { leave_use: { days: r.expr } },
                }),
              );
            }}
          />
          <span className="flex flex-col">
            {t("Günler izin bakiyesinden düşsün")}
            <span className="text-[0.8125rem] text-foreground-muted">
              {t("Formdaki tarihler arasındaki iş günleri düşülür.")}
            </span>
          </span>
        </label>
      )}
      {n.outcome === "approved" && (advances || (money && !lookups.closed.includes("advance"))) && (
        <label className="flex items-start gap-2.5 text-sm">
          <Switch
            className="mt-0.5"
            checked={advances}
            onCheckedChange={(on) =>
              on ? setAdvance("salary") : onDef(withNode(def, id, omit(node, "effect") as FlowNode))
            }
          />
          <span className="flex flex-col">
            {t("Avans kaydı açılsın")}
            <span className="text-[0.8125rem] text-foreground-muted">
              {t("Onaylanan tutar Avanslar sayfasına ödeme bekleyen olarak düşer.")}
            </span>
          </span>
        </label>
      )}
      {n.outcome === "approved" && advances && money && (
        <>
          <Segment
            label={t("Avans türü")}
            value={kind}
            options={[
              ["salary", t("Maaş avansı")],
              ["emergency", t("Acil durum avansı")],
              ...(dates.length ? [["travel", t("İş / seyahat avansı")] as [string, string]] : []),
            ]}
            onChange={(v) => setAdvance(v)}
          />
          {kind !== "travel" && numbers.length > 0 && (
            <Pick
              label={t("Taksit sayısı alanı")}
              value={parts ?? "none"}
              options={[
                ["none", t("Tek seferde kesilsin")],
                ...numbers.map((f): [string, string] => [f.key, f.label || t("Adsız alan")]),
              ]}
              onChange={(v) => setAdvance(kind, undefined, v === "none" ? "" : v)}
            />
          )}
          {kind === "travel" && (
            <Pick
              label={t("Dönüş tarihi alanı")}
              value={advance?.return_on?.var?.slice("input.".length) ?? ""}
              options={dates.map((f): [string, string] => [f.key, f.label || t("Adsız alan")])}
              onChange={(v) => setAdvance("travel", v)}
            />
          )}
        </>
      )}
    </>
  );
}

/** Where each way out leads: the same as dragging a line on the canvas, without the mouse. */
function Exits({ def, id, onDef, names, lookups, node }: FormProps) {
  const exits = exitsOf(node, names);
  if (!exits.length) return null;
  const titles = titlesOf(def, lookups);
  const steps = Object.keys(def.nodes)
    .filter((k) => k !== id)
    .map((k): Option => [k, titles[k]!]);
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">{t("Sonra ne olsun?")}</h3>
      {exits.map((x) => {
        const branch = x.id.startsWith("branch:");
        const to = branch
          ? (node.branches as { next?: string }[])[Number(x.id.slice(7))]?.next
          : (node[x.id] as string | undefined);
        const optional = x.id === "exception";
        return (
          <Pick
            key={x.id}
            label={x.label}
            hint={x.detail}
            value={to ?? (optional ? NONE : "")}
            options={[...(optional ? [[NONE, t("İstisna istenemesin")] as Option] : []), ...steps]}
            placeholder={t("Bir adım seçin")}
            onChange={(v) => onDef(setLink(def, id, x.id, v === NONE ? null : v))}
          />
        );
      })}
    </div>
  );
}

/** The step's own name; empty shows the derived one. */
export function StepName({
  def,
  id,
  onDef,
  title,
}: {
  def: FlowDef;
  id: string;
  onDef: (d: FlowDef) => void;
  title: string;
}) {
  return (
    <Field label={t("Adımın adı")}>
      {(p) => (
        <Input
          {...p}
          maxLength={60}
          placeholder={title}
          value={def.editor?.names?.[id] ?? ""}
          onChange={(e) => onDef(rename(def, id, e.target.value))}
        />
      )}
    </Field>
  );
}
