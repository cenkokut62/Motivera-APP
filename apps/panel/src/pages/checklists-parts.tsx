import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
  IconTile,
  Row,
  Rows,
} from "@motivera/ui";
import { Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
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
  hr: t("İK"),
  manager: t("Yöneticisi"),
  person: t("Kişinin kendisi"),
} as const;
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
}
export interface TaskRow {
  id: string;
  title: string;
  who: keyof typeof WHO_LABEL;
  assignee_name: string | null;
  due_on: string;
  done: boolean;
  auto: boolean;
  comments: number;
}

export function Progress({ run }: { run: Run }) {
  return (
    <span className="flex items-center gap-2 text-xs text-foreground-muted">
      <span aria-hidden className="h-1.5 w-20 overflow-hidden rounded-full bg-border">
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }}
        />
      </span>
      {t("{done}/{total} tamam", { done: run.done, total: run.total })}
      {run.overdue > 0 && <Badge>{t("{count} gecikmiş", { count: run.overdue })}</Badge>}
    </span>
  );
}

const HR = "hr";

/** Who does a task: HR (shared) or an active colleague with an account. */
function OwnerSelect({
  id,
  label,
  value,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  useEffect(() => {
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .not("user_id", "is", null)
      .order("first_name")
      .then(({ data }) => setPeople(data ?? []));
  }, [panel.tenantId]);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label}>
        <SelectValue placeholder={t("Yeni sorumluyu seçin")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={HR}>{t("İK (ortak görev)")}</SelectItem>
        {people.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.first_name} {p.last_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface Comment {
  id: string;
  author_name: string | null;
  body: string;
  created_at: string;
  mine: boolean;
  removable: boolean;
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
    <div className="flex w-full flex-col gap-3 rounded-card border border-border p-3">
      {rows.length > 0 && (
        <ul className="flex flex-col gap-3">
          {rows.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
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
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field
            label={t("Yorum")}
            hint={t("İK ve görevin sorumlusu görür. Görev devredilirse yeni sorumlu da okur.")}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={text}
                maxLength={1000}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            size="sm"
            className="self-start"
            disabled={busy || text.trim() === ""}
          >
            {t("Gönder")}
          </Button>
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
function AddTask({ runId, onAdded }: { runId: string; onAdded: () => void }) {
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
        {(p) => <OwnerSelect id={p.id} label={t("Kim yapar")} value={owner} onChange={setOwner} />}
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

/** One person's list: tasks with ticks; HR adds, hands over or removes tasks and closes it. */
export function RunDialog({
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
  const [rows, setRows] = useState<TaskRow[]>();
  const [changed, setChanged] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TaskRow | null>(null);
  const [talking, setTalking] = useState<string | null>(openTask ?? null);
  const load = useCallback(() => {
    supabase.rpc("checklist_tasks_of", { p_run_id: run.id }).then(({ data }) => {
      setRows((data as TaskRow[] | null) ?? []);
    });
  }, [run.id]);
  useEffect(load, [load]);

  async function tick(t: TaskRow) {
    const { error } = await supabase.rpc("complete_checklist_task", {
      p_task_id: t.id,
      p_done: !t.done,
    });
    if (error) return toast.error(error.message);
    refresh();
  }
  function refresh() {
    setChanged(true);
    setAdding(false);
    setEditing(null);
    waitingChanged();
    load();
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
  const allDone = rows !== undefined && rows.length > 0 && rows.every((r) => r.done);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(changed)}>
      <DialogContent
        icon={MODULE_ICONS.surecler}
        title={title}
        description={t("{kind} listesi · {date} tarihine göre", {
          kind: KIND_LABEL[run.kind],
          date: fmtDay(run.anchor_on),
        })}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(changed)}>
              {t("Kapat", undefined, "close")}
            </Button>
            {run.status === "open" && (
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
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-auto">
            {rows.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start gap-3 py-2.5">
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  aria-label={task.title}
                  checked={task.done}
                  disabled={task.auto || run.status === "closed"}
                  onChange={() => void tick(task)}
                />
                <span className="flex min-w-0 flex-1 basis-56 flex-col">
                  <span
                    className={task.done ? "text-sm text-foreground-muted line-through" : "text-sm"}
                  >
                    {task.title}
                  </span>
                  <span className="text-xs text-foreground-muted">
                    {task.assignee_name ?? WHO_LABEL[task.who]} ·{" "}
                    {t("son gün {date}", { date: fmtDay(task.due_on) })}
                    {task.auto ? t(" · kendiliğinden izlenir") : ""}
                  </span>
                </span>
                {!task.done && task.due_on < new Date().toLocaleDateString("sv-SE") && (
                  <Badge>{t("Gecikmiş")}</Badge>
                )}
                <CommentsButton
                  title={task.title}
                  count={task.comments ?? 0}
                  open={talking === task.id}
                  onClick={() => setTalking(talking === task.id ? null : task.id)}
                />
                {run.status === "open" && !task.done && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("{title}: düzenle", { title: task.title })}
                    aria-expanded={editing === task.id}
                    onClick={() => setEditing(editing === task.id ? null : task.id)}
                  >
                    {t("Düzenle")}
                  </Button>
                )}
                {editing === task.id && (
                  <div className="flex w-full flex-wrap items-center gap-2 pl-7">
                    {!task.auto && (
                      <span className="min-w-52 flex-1">
                        <OwnerSelect
                          label={`${task.title}: yeni sorumlu`}
                          value=""
                          onChange={(v) => void reassign(task, v)}
                        />
                      </span>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => setRemoving(task)}>
                      {t("Görevi sil")}
                    </Button>
                  </div>
                )}
                {talking === task.id && (
                  <TaskComments
                    taskId={task.id}
                    canWrite={run.status === "open"}
                    onCount={(n) =>
                      setRows((xs) =>
                        xs?.map((x) => (x.id === task.id ? { ...x, comments: n } : x)),
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {run.status === "open" &&
          (adding ? (
            <AddTask runId={run.id} onAdded={refresh} />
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
      </DialogContent>
    </Dialog>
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
  const [people, setPeople] = useState<{ id: string; name: string; hire: string | null }[]>([]);
  const [who, setWho] = useState(employeeId ?? "");
  const [kind, setKind] = useState<Kind>(defaultKind ?? "onboarding");
  const [date, setDate] = useState(new Date().toLocaleDateString("sv-SE"));
  const [count, setCount] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("employees")
      .select("id, first_name, last_name, hire_date")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          (
            (data as
              | { id: string; first_name: string; last_name: string; hire_date: string | null }[]
              | null) ?? []
          ).map((e) => ({
            id: e.id,
            name: `${e.first_name} ${e.last_name}`,
            hire: e.hire_date,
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

  function pickKind(k: Kind) {
    setKind(k);
    const p = people.find((x) => x.id === who);
    if (k === "onboarding" && p?.hire) setDate(p.hire);
  }
  function pickPerson(id: string) {
    setWho(id);
    const p = people.find((x) => x.id === id);
    if (kind === "onboarding" && p?.hire) setDate(p.hire);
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
        icon={MODULE_ICONS.surecler}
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
                <Select value={who} onValueChange={pickPerson}>
                  <SelectTrigger id={p.id}>
                    <SelectValue placeholder={t("Kişi seçin")} />
                  </SelectTrigger>
                  <SelectContent>
                    {people.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
export function ChecklistSection({ employeeId, name }: { employeeId: string; name: string }) {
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
        <RunDialog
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
