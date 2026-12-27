import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { CalendarClock, CircleCheck, Trash2 } from "@motivera/ui/icons";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import { own } from "./payroll-section";

const moment = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });
const day = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "short" });
/** "2026-12-30" as that day here, not at midnight UTC. */
export const dueDay = (date: string) => day.format(new Date(`${date}T00:00:00`));

/** What chat_tasks_of says about one task on a message. */
export interface MessageTask {
  id: string;
  message_id: string;
  title: string;
  assignee_name: string | null;
  due_on: string | null;
  done: boolean;
  can_close: boolean;
  can_delete: boolean;
}

/** Nine in the morning, `days` from today, on this device's clock. */
function morning(now: Date, days: number) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
}
export function reminderTimes(now = new Date()): [string, Date][] {
  return [
    [t("1 saat sonra"), new Date(now.getTime() + 3_600_000)],
    [t("Yarın 09:00"), morning(now, 1)],
    [t("Gelecek pazartesi 09:00"), morning(now, (8 - now.getDay()) % 7 || 7)],
  ];
}

export function RemindDialog({
  messageId,
  at,
  onClose,
  onDone,
}: {
  messageId: string;
  /** The reminder already set, if any. */
  at?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  async function set(when: Date | null) {
    setBusy(true);
    const { error } = await supabase.rpc("chat_remind", {
      p_message_id: messageId,
      p_at: when?.toISOString() ?? null,
    });
    setBusy(false);
    if (error)
      return void toast.error(
        error.code === "22023" ? error.message : t("Hatırlatma kaydedilemedi"),
      );
    toast.success(
      when
        ? t("{date} tarihinde hatırlatılacak", { date: moment.format(when) })
        : t("Hatırlatma kaldırıldı"),
    );
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CalendarClock}
        title={t("Bana hatırlat")}
        description={
          at
            ? t("Kurulu hatırlatma: {date}", { date: moment.format(new Date(at)) })
            : t("Hatırlatmayı yalnızca siz görürsünüz.")
        }
      >
        <div className="flex flex-col gap-2">
          {reminderTimes().map(([label, when]) => (
            <Button key={label} variant="secondary" disabled={busy} onClick={() => void set(when)}>
              {label}
            </Button>
          ))}
          <form
            onSubmit={own(() => custom && void set(new Date(custom)))}
            className="mt-2 flex items-end gap-2"
          >
            <Field label={t("Başka bir zaman")} className="flex-1">
              {(p) => (
                <Input
                  {...p}
                  type="datetime-local"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" disabled={busy || !custom}>
              {t("Kur")}
            </Button>
          </form>
          {at && (
            <Button variant="ghost" disabled={busy} onClick={() => void set(null)}>
              <Trash2 />
              {t("Hatırlatmayı kaldır")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NewTaskDialog({
  messageId,
  compose,
  people,
  onClose,
  onDone,
}: {
  /** null: the task has no message yet; its title is posted first and the task hangs on that. */
  messageId: string | null;
  compose?: { conversationId: string; thread?: string };
  people: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(people.length === 1 ? people[0]!.id : "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  // One id for the posted title, so a retry after a lost answer does not post it twice.
  const posted = useRef(crypto.randomUUID());
  async function save() {
    if (!title.trim() || !assignee) return;
    setBusy(true);
    let target = messageId;
    if (!target) {
      target = posted.current;
      const sent = await supabase.rpc("chat_send", {
        p_conversation_id: compose!.conversationId,
        p_id: target,
        p_body: title.trim(),
        p_thread: compose!.thread ?? null,
        p_mentions: [],
      });
      if (sent.error) {
        setBusy(false);
        return void toast.error(
          sent.error.code === "22023" ? sent.error.message : t("Görev oluşturulamadı"),
        );
      }
    }
    const { error } = await supabase.rpc("chat_task_create", {
      p_message_id: target,
      p_title: title,
      p_assignee: assignee,
      p_due_on: due || null,
    });
    setBusy(false);
    if (error) {
      if (messageId)
        return void toast.error(error.code === "22023" ? error.message : t("Görev oluşturulamadı"));
      // The message is already there: close, so that a second try does not post it again.
      toast.error(t("Mesaj gönderildi ama görev açılamadı. Mesajın menüsünden yeniden deneyin."), {
        description: error.code === "22023" ? error.message : undefined,
      });
      return onDone();
    }
    toast.success(t("Görev verildi"));
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CircleCheck}
        title={t("Görev oluştur")}
        description={
          messageId
            ? t("Başlığı siz yazarsınız, görev mesaja bağlanır.")
            : t("Başlık sohbete mesaj olarak gider, görev ona bağlanır.")
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="chat-task" disabled={busy || !title.trim() || !assignee}>
              {t("Görevi ver")}
            </Button>
          </>
        }
      >
        <form id="chat-task" onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label={t("Görev")}>
            {(p) => (
              <Input
                {...p}
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Kime")}>
            {(p) => (
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger id={p.id}>
                  <SelectValue placeholder={t("Kişi seçin")} />
                </SelectTrigger>
                <SelectContent>
                  {people.map((x) => (
                    <SelectItem key={x.id} value={x.id}>
                      {x.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={t("Son tarih (isteğe bağlı)")}>
            {(p) => (
              <Input {...p} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The tasks made from one message, under it. */
export function MessageTasks({ tasks, onDone }: { tasks: MessageTask[]; onDone: () => void }) {
  const [deleting, setDeleting] = useState<MessageTask | null>(null);
  async function close(id: string, remove: boolean) {
    const { error } = await supabase.rpc("chat_task_close", { p_task_id: id, p_delete: remove });
    if (error) return void toast.error(t("Görev güncellenemedi"));
    onDone();
  }
  return (
    <ul className="flex w-80 max-w-full min-w-0 flex-col gap-1">
      {tasks.map((task) => (
        <li
          key={task.id}
          className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 rounded-control border border-border px-2.5 py-1.5 text-xs"
        >
          <CircleCheck
            aria-hidden
            className={task.done ? "size-4 shrink-0 text-success" : "size-4 shrink-0 text-primary"}
          />
          <span className="flex min-w-0 flex-1 basis-40 flex-col">
            <span className="line-clamp-2 font-medium break-words">{task.title}</span>
            <span className="truncate text-foreground-muted">
              {[
                task.assignee_name,
                task.due_on && dueDay(task.due_on),
                task.done && t("Tamamlandı"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {task.can_close && (
            <Button size="sm" variant="ghost" onClick={() => void close(task.id, false)}>
              {t("Tamamla")}
            </Button>
          )}
          {task.can_delete && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("{x} görevini sil", { x: task.title })}
              onClick={() => setDeleting(task)}
            >
              <Trash2 />
            </Button>
          )}
        </li>
      ))}
      <ConfirmDialog
        icon={<Trash2 />}
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("Görev silinsin mi?")}
        points={[t("Görev verilen kişinin listesinden de kalkar."), t("Bu işlem geri alınamaz.")]}
        confirmLabel={t("Görevi sil")}
        onConfirm={async () => {
          if (deleting) await close(deleting.id, true);
          setDeleting(null);
        }}
      />
    </ul>
  );
}

/** A task given to the signed-in person, in the inbox. */
export interface ChatTask {
  id: string;
  /** null once the message cannot be opened any more. */
  conversation_id: string | null;
  message_id: string | null;
  title: string;
  from_name: string | null;
  due_on: string | null;
  created_at: string;
}

export function ChatTaskDetail({ task, onDone }: { task: ChatTask; onDone: () => void }) {
  const panel = usePanel();
  async function close() {
    const { error } = await supabase.rpc("chat_task_close", { p_task_id: task.id });
    if (error) return void toast.error(t("Görev güncellenemedi"));
    toast.success(t("Görev tamamlandı"));
    waitingChanged();
    onDone();
  }
  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 basis-56 flex-col">
          <h2 className="font-heading text-xl font-semibold">{task.title}</h2>
          <p className="text-sm text-foreground-muted">
            {[
              task.from_name && t("{name} verdi", { name: task.from_name }),
              task.due_on && t("Son gün {date}", { date: dueDay(task.due_on) }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Button onClick={() => void close()}>
          <CircleCheck />
          {t("Tamamladım")}
        </Button>
      </header>
      {task.conversation_id ? (
        <Link
          className="self-start text-sm font-medium text-primary underline underline-offset-2"
          to={`/${panel.slug}/sohbet/${task.conversation_id}?mesaj=${task.message_id}`}
        >
          {t("Mesaja git")}
        </Link>
      ) : (
        <p className="text-sm text-foreground-muted">{t("Bağlı mesaj artık açılamıyor.")}</p>
      )}
    </>
  );
}
