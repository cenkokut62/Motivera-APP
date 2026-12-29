import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Illustration,
  Input,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  Textarea,
  toast,
  IconTile,
  Row,
  Rows,
  cn,
} from "@motivera/ui";
import { Trash2, Users, LogOut } from "@motivera/ui/icons";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";

export type Kind = "onboarding" | "offboarding";
export const KIND_LABEL: Record<Kind, string> = {
  onboarding: t("İşe giriş"),
  offboarding: t("İşten çıkış"),
};
export const WHO_LABEL = {
  hr: t("Süreç yetkilileri"),
  manager: t("Yöneticisi"),
  person: t("Kişinin kendisi"),
  head: t("Birim yöneticisi"),
  unit: t("Birim"),
  position: t("Pozisyon"),
  employee: t("Kişi"),
} as const;
export type Who = keyof typeof WHO_LABEL;

/** Who a task belongs to, in words: the person, else the shared unit, position or permission holders. */
export function ownerText(who: Who, person: string | null, owner: string | null) {
  if (person) return person;
  if (who === "unit" && owner) return t("{name} birimi", { name: owner });
  if (who === "position" && owner) return owner;
  return WHO_LABEL.hr;
}

const today = () => new Date().toLocaleDateString("sv-SE");
export const daysUntil = (iso: string) =>
  Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today())) / 86_400_000);
export const dayText = (d: number) =>
  d < 0
    ? t("{count} gün gecikti", { count: -d })
    : d === 0
      ? t("Bugün")
      : d === 1
        ? t("Yarın")
        : t("{count} gün sonra", { count: d });
export const SYSTEM_LABEL = {
  assets_returned: t("Zimmetler iade edilince kendiliğinden tamamlanır"),
  documents_confirmed: t("Evraklar onaylanınca kendiliğinden tamamlanır"),
} as const;
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
const yearFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});
export const fmtDay = (iso: string) =>
  (iso.startsWith(String(new Date().getFullYear())) ? dateFmt : yearFmt).format(
    new Date(`${iso.slice(0, 10)}T00:00:00`),
  );

export interface Run {
  id: string;
  kind: Kind;
  anchor_on: string;
  status: "open" | "closed";
  total: number;
  done: number;
  overdue: number;
  employee_id?: string;
}
export interface TaskRow {
  id: string;
  title: string;
  who: Who;
  assignee_id: string | null;
  assignee_name: string | null;
  owner_name: string | null;
  due_on: string;
  done: boolean;
  auto: boolean;
  comments: number;
}

/** One segment per task, the next one red when something is late. */
export function Progress({ run }: { run: Run }) {
  return (
    <span className="flex items-center gap-2 text-xs whitespace-nowrap text-foreground-muted tabular-nums">
      {run.total > 15 ? (
        <span aria-hidden className="h-1.5 w-24 overflow-hidden rounded-full bg-border">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${(run.done / run.total) * 100}%` }}
          />
        </span>
      ) : (
        <span aria-hidden className="flex h-1.5 w-24 gap-0.5">
          {Array.from({ length: run.total }, (_, i) => (
            <span
              key={i}
              className={cn(
                "flex-1 rounded-full",
                i < run.done
                  ? "bg-primary"
                  : run.overdue && i === run.done
                    ? "bg-danger"
                    : "bg-border",
              )}
            />
          ))}
        </span>
      )}
      {t("{done}/{total} tamam", { done: run.done, total: run.total })}
      {run.overdue > 0 && (
        <Badge tone="danger">{t("{count} gecikmiş", { count: run.overdue })}</Badge>
      )}
    </span>
  );
}

export function OwnerAvatar({
  id,
  name,
  size = 24,
}: {
  id: string | null;
  name: string | null;
  size?: number;
}) {
  return id && name ? (
    <Avatar name={name} id={id} size={size} />
  ) : (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-on-accent-soft"
      style={{ width: size, height: size }}
    >
      <Users className="size-3.5" />
    </span>
  );
}

const HR = "hr";

/** Colleagues who can be handed a task: active, with an account. */
function usePeople() {
  const panel = usePanel();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .not("user_id", "is", null)
      .order("first_name")
      .then(({ data }) =>
        setPeople((data ?? []).map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}` }))),
      );
  }, [panel.tenantId]);
  return people;
}

const ownerOptions = (people: { id: string; name: string }[]) => [
  {
    value: HR,
    label: WHO_LABEL.hr,
    detail: t("Yetkiye göre"),
    icon: <OwnerAvatar id={null} name={null} size={20} />,
  },
  ...people.map((p) => ({
    value: p.id,
    label: p.name,
    icon: <Avatar name={p.name} id={p.id} size={20} />,
  })),
];

interface Comment {
  id: string;
  author_name: string | null;
  body: string;
  created_at: string;
  mine: boolean;
  removable: boolean;
  author_employee_id: string | null;
}
const commentTime = new Intl.DateTimeFormat(dateLocale(), {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Opens a task's comments; the count is part of its name. */
export function CommentsButton({
  title,
  count,
  open,
  onClick,
}: {
  title: string;
  count: number;
  open: boolean;
  onClick: () => void;
}) {
  const label = count > 0 ? t("Yorumlar ({total})", { total: count }) : t("Yorum yap");
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={`${title}: ${label}`}
      aria-expanded={open}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

/** Comments of one task, for its owner and HR; reading them marks the notification read. */
export function TaskComments({
  taskId,
  canWrite,
  onCount,
}: {
  taskId: string;
  canWrite: boolean;
  onCount: (n: number) => void;
}) {
  const [rows, setRows] = useState<Comment[]>();
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Comment | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("checklist_comments_of", { p_task_id: taskId });
    setFailed(!!error);
    if (!error) setRows(data as Comment[]);
    return error ? null : (data as Comment[]).length;
  }, [taskId]);
  useEffect(() => void load(), [load]);

  async function reload() {
    const n = await load();
    if (n !== null) onCount(n);
  }
  async function add() {
    setBusy(true);
    const { error } = await supabase.rpc("add_checklist_comment", {
      p_task_id: taskId,
      p_body: text,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setText("");
    await reload();
  }
  async function remove(c: Comment) {
    setRemoving(null);
    const { error } = await supabase.rpc("remove_checklist_comment", { p_comment_id: c.id });
    if (error) return toast.error(t("Yorum silinemedi"));
    await reload();
  }

  if (failed) return <p className="text-sm text-foreground-muted">{t("Yorumlar yüklenemedi.")}</p>;
  if (rows === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  return (
    <div className="flex w-full flex-col gap-3 pl-8">
      {rows.length > 0 && (
        <ul className="flex flex-col gap-3">
          {rows.map((c) => (
            <li key={c.id} className="flex items-start gap-2.5">
              <Avatar
                name={c.author_name ?? t("Firma yetkilisi")}
                id={c.author_employee_id ?? c.id}
                size={24}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xs text-foreground-muted">
                  {c.mine ? t("Siz") : (c.author_name ?? t("Firma yetkilisi"))} ·{" "}
                  {commentTime.format(new Date(c.created_at))}
                </span>
                <span className="text-sm break-words whitespace-pre-line">{c.body}</span>
              </span>
              {c.removable && (
                <Button size="sm" variant="ghost" onClick={() => setRemoving(c)}>
                  {t("Sil")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="flex items-end gap-2">
            <Textarea
              aria-label={t("Yorum")}
              placeholder={t("Yorum yaz")}
              rows={1}
              className="min-h-10 flex-1"
              value={text}
              maxLength={1000}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" variant="secondary" disabled={busy || text.trim() === ""}>
              {t("Gönder")}
            </Button>
          </div>
          <p className="text-xs text-foreground-muted">
            {t(
              "Süreç yetkilileri ve görevin sorumluları görür. Görev devredilirse yeni sorumlu da okur.",
            )}
          </p>
        </form>
      ) : (
        rows.length === 0 && <p className="text-sm text-foreground-muted">{t("Yorum yok.")}</p>
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t("Yorum silinsin mi?")}
        description={removing?.body}
        points={[t("Yorum herkes için silinir."), t("Bu işlem geri alınamaz.")]}
        confirmLabel={t("Yorumu sil")}
        tone="danger"
        onConfirm={() => removing && void remove(removing)}
      />
    </div>
  );
}

/** An extra task for this person only; the firm's list does not change. */
function AddTask({
  runId,
  people,
  onAdded,
}: {
  runId: string;
  people: { id: string; name: string }[];
  onAdded: () => void;
}) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(HR);
  const [due, setDue] = useState(new Date().toLocaleDateString("sv-SE"));
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    const { error } = await supabase.rpc("add_checklist_task", {
      p_run_id: runId,
      p_title: title,
      p_assignee_id: owner === HR ? null : owner,
      p_due_on: due,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Görev eklendi"));
    onAdded();
  }
  return (
    <form
      className="grid gap-3 rounded-card border border-border p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <Field label={t("Görev")} className="sm:col-span-2">
        {(p) => (
          <Input {...p} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
        )}
      </Field>
      <Field label={t("Kim yapar")}>
        {(p) => (
          <SearchSelect
            id={p.id}
            label={t("Kim yapar")}
            searchPlaceholder={t("Kişi ara")}
            value={owner}
            onChange={setOwner}
            options={ownerOptions(people)}
          />
        )}
      </Field>
      <Field label={t("Son gün")}>
        {(p) => <Input {...p} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
      </Field>
      <Button
        type="submit"
        size="sm"
        className="justify-self-start"
        disabled={busy || !title.trim() || !due}
      >
        {t("Görevi ekle")}
      </Button>
    </form>
  );
}

/** One task with its tick, due badge and comments; `children` adds owner and delete controls. */
export function TaskLine({
  title,
  sub,
  done,
  disabled,
  due,
  count,
  talking,
  onTick,
  onTalk,
  onCount,
  canWrite,
  taskId,
  lead,
  children,
}: {
  taskId: string;
  title: string;
  sub: string;
  done: boolean;
  disabled?: boolean;
  due: string;
  count: number;
  talking: boolean;
  canWrite: boolean;
  onTick: () => void;
  onTalk: () => void;
  onCount: (n: number) => void;
  lead?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const d = daysUntil(due);
  const still = useReducedMotion();
  return (
    <motion.li
      exit={still ? undefined : { opacity: 0, x: 24 }}
      className="flex flex-wrap items-center gap-3 py-3"
    >
      <Checkbox
        checked={done}
        disabled={disabled}
        onCheckedChange={onTick}
        aria-label={t("{title} tamamlandı", { title })}
      />
      {lead}
      <span className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className={cn("text-sm font-medium", done && "text-foreground-muted line-through")}>
          {title}
        </span>
        <span className="text-xs text-foreground-muted">{sub}</span>
      </span>
      {!done && (
        <Badge tone={d < 0 ? "danger" : d <= 2 ? "warning" : "neutral"}>{dayText(d)}</Badge>
      )}
      <CommentsButton title={title} count={count} open={talking} onClick={onTalk} />
      {children}
      {talking && <TaskComments taskId={taskId} canWrite={canWrite} onCount={onCount} />}
    </motion.li>
  );
}

/** One person's list in a side panel: HR ticks, adds, hands over or removes tasks and closes it. */
export function RunSheet({
  run,
  title,
  openTask,
  onClose,
}: {
  run: Run;
  title: string;
  /** Task whose comments are shown at once (from a notification). */
  openTask?: string;
  onClose: (changed: boolean) => void;
}) {
  const panel = usePanel();
  const people = usePeople();
  const [rows, setRows] = useState<TaskRow[]>();
  const [changed, setChanged] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TaskRow | null>(null);
  const [talking, setTalking] = useState<string | null>(openTask ?? null);
  const load = useCallback(() => {
    supabase.rpc("checklist_tasks_of", { p_run_id: run.id }).then(({ data }) => {
      setRows((data as TaskRow[] | null) ?? []);
    });
  }, [run.id]);
  useEffect(load, [load]);

  function refresh() {
    setChanged(true);
    setAdding(false);
    waitingChanged();
    load();
  }
  async function tick(task: TaskRow) {
    const { error } = await supabase.rpc("complete_checklist_task", {
      p_task_id: task.id,
      p_done: !task.done,
    });
    if (error) return toast.error(error.message);
    refresh();
  }
  async function reassign(task: TaskRow, owner: string) {
    const { error } = await supabase.rpc("reassign_checklist_task", {
      p_task_id: task.id,
      p_assignee_id: owner === HR ? null : owner,
    });
    if (error) return toast.error(error.message);
    toast.success(t("Görev devredildi"));
    refresh();
  }
  async function remove(task: TaskRow) {
    setRemoving(null);
    const { error } = await supabase.rpc("remove_checklist_task", { p_task_id: task.id });
    if (error) return toast.error(error.message);
    toast.success(t("Görev silindi"));
    refresh();
  }
  async function close() {
    const { error } = await supabase.rpc("close_checklist", { p_run_id: run.id });
    if (error) return toast.error(error.message);
    toast.success(t("Liste kapatıldı"));
    waitingChanged();
    onClose(true);
  }
  const done = rows?.filter((r) => r.done).length ?? 0;
  const allDone = !!rows?.length && done === rows.length;
  const open = run.status === "open";

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose(changed)}
      icon={MODULE_ICONS.surecler}
      title={title}
      description={t("{kind} listesi · {date} tarihine göre", {
        kind: KIND_LABEL[run.kind],
        date: fmtDay(run.anchor_on),
      })}
      footer={
        <>
          {run.employee_id && panel.permissions.has("employees.view") && (
            <Button asChild variant="secondary">
              <Link to={`/${panel.slug}/personel/${run.employee_id}?sekme=surecler`}>
                {t("Personel kartı")}
              </Link>
            </Button>
          )}
          {open && (
            <Button onClick={() => void close()} variant={allDone ? "primary" : "secondary"}>
              {allDone ? t("Listeyi bitir") : t("Listeyi kapat")}
            </Button>
          )}
        </>
      }
    >
      {rows === undefined ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : (
        <>
          <Progress
            run={{
              ...run,
              total: rows.length,
              done,
              overdue: rows.filter((r) => !r.done && daysUntil(r.due_on) < 0).length,
            }}
          />
          <ul className="divide-y divide-border">
            {rows.map((task) => {
              const owner = ownerText(task.who, task.assignee_name, task.owner_name);
              return (
                <TaskLine
                  key={task.id}
                  taskId={task.id}
                  title={task.title}
                  sub={[owner, fmtDay(task.due_on), task.auto && t("kendiliğinden izlenir")]
                    .filter(Boolean)
                    .join(" · ")}
                  done={task.done}
                  disabled={task.auto || !open}
                  due={task.due_on}
                  count={task.comments ?? 0}
                  talking={talking === task.id}
                  canWrite={open}
                  onTick={() => void tick(task)}
                  onTalk={() => setTalking(talking === task.id ? null : task.id)}
                  onCount={(n) =>
                    setRows((xs) => xs?.map((x) => (x.id === task.id ? { ...x, comments: n } : x)))
                  }
                >
                  {open && !task.done && task.auto && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("{title}: sil", { title: task.title })}
                      onClick={() => setRemoving(task)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                  {open && !task.done && !task.auto && (
                    <span className="order-last flex w-full items-center gap-2 pl-8">
                      <span className="w-64 max-w-full">
                        <SearchSelect
                          label={t("{title}: yeni sorumlu", { title: task.title })}
                          aria-label={t("{title}: yeni sorumlu", { title: task.title })}
                          searchPlaceholder={t("Kişi ara")}
                          placeholder={owner}
                          value={task.assignee_id ?? (task.who === HR ? HR : "")}
                          onChange={(v) => void reassign(task, v)}
                          options={ownerOptions(people)}
                        />
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="ml-auto"
                        aria-label={t("{title}: sil", { title: task.title })}
                        onClick={() => setRemoving(task)}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  )}
                </TaskLine>
              );
            })}
          </ul>
        </>
      )}
      {open &&
        (adding ? (
          <AddTask runId={run.id} people={people} onAdded={refresh} />
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() => setAdding(true)}
          >
            {t("Bu kişiye görev ekle")}
          </Button>
        ))}
      <ConfirmDialog
        icon={<Trash2 />}
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t("Görev silinsin mi?")}
        description={removing?.title}
        points={[
          t("Yalnızca bu kişinin listesinden silinir."),
          t("Firmanın hazır listesi değişmez."),
        ]}
        confirmLabel={t("Görevi sil")}
        onConfirm={() => removing && void remove(removing)}
      />
    </Sheet>
  );
}

/** Start a list: pick the person (or fixed), the kind and the date; a one-line preview says what happens. */
export function StartDialog({
  employeeId,
  defaultKind,
  onClose,
}: {
  employeeId?: string;
  defaultKind?: Kind;
  onClose: (started: boolean) => void;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<
    { id: string; name: string; hire: string | null; leave: string | null }[]
  >([]);
  const [who, setWho] = useState(employeeId ?? "");
  const [kind, setKind] = useState<Kind>(defaultKind ?? "onboarding");
  const [date, setDate] = useState(new Date().toLocaleDateString("sv-SE"));
  const [count, setCount] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("employees")
      .select("id, first_name, last_name, hire_date, leave_date")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          (
            (data as
              | {
                  id: string;
                  first_name: string;
                  last_name: string;
                  hire_date: string | null;
                  leave_date: string | null;
                }[]
              | null) ?? []
          ).map((e) => ({
            id: e.id,
            name: `${e.first_name} ${e.last_name}`,
            hire: e.hire_date,
            leave: e.leave_date,
          })),
        ),
      );
    supabase.rpc("list_checklist_templates", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      const m: Record<string, number> = {};
      for (const t of (data as { kind: string; items: unknown[] }[] | null) ?? [])
        m[t.kind] = t.items.length;
      setCount(m);
    });
  }, [panel.tenantId]);

  /** The card already knows the day: hire date for joining, leave date for leaving. */
  function prefill(id: string, k: Kind) {
    const p = people.find((x) => x.id === id);
    const known = k === "onboarding" ? p?.hire : p?.leave;
    if (known) setDate(known);
  }
  function pickKind(k: Kind) {
    setKind(k);
    prefill(who, k);
  }
  function pickPerson(id: string) {
    setWho(id);
    prefill(id, kind);
  }

  async function start() {
    setBusy(true);
    const { error } = await supabase.rpc("start_checklist", {
      p_employee_id: who,
      p_kind: kind,
      p_anchor: date,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Liste başlatıldı, görev sahiplerine bildirim gitti"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        aside={
          <>
            <Illustration name="flow" />
            <p className="text-sm text-foreground-muted">
              {t("Görevler sahiplerine bildirilir; son günler seçtiğiniz tarihe göre hesaplanır.")}
            </p>
          </>
        }
        title={t("Süreç başlat")}
        description={t(
          "Seçtiğiniz liste kişi için görevlere dönüşür; her görevin sahibi ve son günü otomatik belirlenir.",
        )}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void start()} disabled={busy || !who}>
              {t("Başlat")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {!employeeId && (
            <Field label={t("Kişi")}>
              {(p) => (
                <SearchSelect
                  id={p.id}
                  label={t("Kişi")}
                  placeholder={t("Kişi seçin")}
                  searchPlaceholder={t("Kişi ara")}
                  value={who}
                  onChange={pickPerson}
                  options={people.map((e) => ({
                    value: e.id,
                    label: e.name,
                    icon: <Avatar name={e.name} id={e.id} size={20} />,
                  }))}
                />
              )}
            </Field>
          )}
          <Field label={t("Hangi liste?")}>
            {(p) => (
              <Select value={kind} onValueChange={(v) => pickKind(v as Kind)}>
                <SelectTrigger id={p.id}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {KIND_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={kind === "onboarding" ? t("İşe başlama tarihi") : t("Son çalışma günü")}>
            {(p) => (
              <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
          <p className="text-sm text-foreground-muted">
            {t("{total} görev oluşturulur. Son günler bu tarihe göre hesaplanır.", {
              total: count[kind] ?? "…",
            })}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The "Süreçler" tab of the personnel card. */
export function ChecklistSection({
  employeeId,
  name,
  onOffboard,
}: {
  employeeId: string;
  name: string;
  /** Ends the employment; a list alone does not. */
  onOffboard?: () => void;
}) {
  const [runs, setRuns] = useState<Run[]>();
  const [starting, setStarting] = useState<Kind | null>(null);
  const [open, setOpen] = useState<Run | null>(null);
  const load = useCallback(() => {
    supabase.rpc("employee_checklist_runs", { p_employee_id: employeeId }).then(({ data }) => {
      setRuns((data as Run[] | null) ?? []);
    });
  }, [employeeId]);
  useEffect(load, [load]);

  return (
    <Block
      title={t("Süreçler")}
      icon={MODULE_ICONS.surecler}
      note={t("İşe giriş ya da işten çıkış görevlerini tek listede başlatın ve izleyin.")}
      action={
        <>
          <Button variant="secondary" onClick={() => setStarting("onboarding")}>
            {t("İşe giriş listesi başlat")}
          </Button>
          <Button variant="secondary" onClick={() => setStarting("offboarding")}>
            {t("İşten çıkış listesi başlat")}
          </Button>
          {onOffboard && (
            <Button variant="secondary" onClick={onOffboard}>
              <LogOut />
              {t("İşten ayır")}
            </Button>
          )}
        </>
      }
    >
      {runs === undefined ? (
        <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : runs.length === 0 ? (
        <EmptyState title={t("Bu kişi için başlatılmış liste yok")} />
      ) : (
        <Rows>
          {runs.map((r) => (
            <Row
              key={r.id}
              lead={<IconTile icon={MODULE_ICONS.surecler} />}
              title={KIND_LABEL[r.kind]}
              detail={`${fmtDay(r.anchor_on)}${r.status === "closed" ? t(" · kapandı") : ""}`}
            >
              <Progress run={r} />
              <Button size="sm" variant="secondary" onClick={() => setOpen(r)}>
                {t("Görevleri aç")}
              </Button>
            </Row>
          ))}
        </Rows>
      )}
      {starting && (
        <StartDialog
          employeeId={employeeId}
          defaultKind={starting}
          onClose={(s) => {
            setStarting(null);
            if (s) load();
          }}
        />
      )}
      {open && (
        <RunSheet
          run={open}
          title={name}
          onClose={(c) => {
            setOpen(null);
            if (c) load();
          }}
        />
      )}
    </Block>
  );
}

/** On the card of a person who left: remind HR to start the exit list when none exists. */
export function LeaverChecklistNotice({
  employeeId,
  onOpen,
}: {
  employeeId: string;
  onOpen: () => void;
}) {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_checklist_runs", { p_employee_id: employeeId }).then(({ data }) => {
      if (!cancelled)
        setMissing(!((data as Run[] | null) ?? []).some((r) => r.kind === "offboarding"));
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);
  if (!missing) return null;
  return (
    <p
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-background px-4 py-3 text-sm"
    >
      {t("Bu kişi için işten çıkış listesi başlatılmadı.")}
      <Button size="sm" variant="secondary" onClick={onOpen}>
        {t("Süreçler sekmesini aç")}
      </Button>
    </p>
  );
}
