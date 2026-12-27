import { Button, Dialog, DialogContent, Field, Input, toast } from "@motivera/ui";
import { dateLocale, storedLocale, t } from "@motivera/ui/i18n";
import { serverText } from "@motivera/shared";
import { CalendarClock, Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { reminderTimes } from "./chat-tasks";
import { own } from "./payroll-section";

const moment = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium", timeStyle: "short" });
export const SCHEDULED_CHANGED = "motivera-chat-scheduled";

/** Nine in the morning of a plain date ("2027-01-04"), on this device's clock. */
export function morningOf(day: string) {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return new Date(y!, m! - 1, d!, 9);
}

export async function scheduleMessage(
  m: { conversationId: string; id: string; body: string; mentions: string[]; important: boolean },
  when: Date,
) {
  const { error } = await supabase.rpc("chat_schedule", {
    p_conversation_id: m.conversationId,
    p_id: m.id,
    p_body: m.body,
    p_send_at: when.toISOString(),
    p_mentions: m.mentions,
    p_important: m.important,
  });
  if (error) {
    toast.error(error.code === "22023" ? error.message : t("Mesaj zamanlanamadı"));
    return false;
  }
  toast.success(t("Mesaj {date} tarihinde gönderilecek", { date: moment.format(when) }));
  window.dispatchEvent(new Event(SCHEDULED_CHANGED));
  return true;
}

export function ScheduleDialog({
  conversationId,
  body,
  mentions,
  important,
  back,
  onClose,
  onDone,
}: {
  conversationId: string;
  body: string;
  mentions: string[];
  important: boolean;
  /** The day the other person is back from leave. */
  back?: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useRef(crypto.randomUUID());
  async function schedule(when: Date) {
    setBusy(true);
    const ok = await scheduleMessage(
      { conversationId, id: id.current, body, mentions, important },
      when,
    );
    setBusy(false);
    if (ok) onDone();
  }
  const times: [string, Date][] = [
    ...(back && morningOf(back) > new Date()
      ? [[t("Döndüğü gün 09:00"), morningOf(back)] as [string, Date]]
      : []),
    ...reminderTimes(),
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CalendarClock}
        title={t("Sonra gönder")}
        description={t(
          "Zamanı gelince sizin adınıza gönderilir. Zamanlanmış mesajları yalnızca siz görürsünüz.",
        )}
      >
        <div className="flex flex-col gap-2">
          {times.map(([label, when]) => (
            <Button
              key={label}
              variant="secondary"
              disabled={busy}
              onClick={() => void schedule(when)}
            >
              {label}
            </Button>
          ))}
          <form
            onSubmit={own(() => custom && void schedule(new Date(custom)))}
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
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface Scheduled {
  id: string;
  conversation_id: string;
  body: string;
  send_at: string;
  failed: string | null;
}

/** The person's waiting messages, in place of the conversation list. */
export function ScheduledList({
  base,
  nameOf,
}: {
  base: string;
  nameOf: (conversationId: string) => string;
}) {
  const { tenantId } = usePanel();
  const [list, setList] = useState<Scheduled[] | null>();
  const load = useCallback(() => {
    void supabase.rpc("chat_scheduled_of", { p_tenant_id: tenantId }).then(({ data, error }) => {
      setList(error ? null : ((data ?? []) as Scheduled[]));
    });
  }, [tenantId]);
  useEffect(() => {
    load();
    window.addEventListener(SCHEDULED_CHANGED, load);
    return () => window.removeEventListener(SCHEDULED_CHANGED, load);
  }, [load]);
  async function cancel(id: string) {
    const { data, error } = await supabase.rpc("chat_unschedule", { p_id: id });
    if (error) return void toast.error(t("Zamanlanmış mesaj silinemedi"));
    if (data === false) toast.info(t("Bu mesaj zaten gönderilmiş"));
    load();
  }
  const note = "px-2 py-3 text-sm text-foreground-muted";
  if (list === undefined) return <p className={note}>{t("Yükleniyor…")}</p>;
  if (list === null) return <p className={note}>{t("Mesajlar yüklenemedi.")}</p>;
  if (list.length === 0) return <p className={note}>{t("Zamanlanmış mesajınız yok.")}</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {list.map((s) => (
        <li key={s.id} className="flex items-start gap-1 rounded-[12px] px-2 py-2">
          <Link
            to={`${base}/${s.conversation_id}`}
            className="flex min-w-0 flex-1 flex-col gap-0.5"
          >
            <span className="truncate text-xs text-foreground-muted">
              {nameOf(s.conversation_id)} · {moment.format(new Date(s.send_at))}
            </span>
            <span className="line-clamp-2 text-sm break-words">{s.body}</span>
            {s.failed && (
              <span className="text-xs font-medium text-danger">
                {t("Gönderilemedi: {reason}", { reason: serverText(s.failed, storedLocale()) })}
              </span>
            )}
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("{x} mesajını iptal et", { x: s.body.slice(0, 40) })}
            onClick={() => void cancel(s.id)}
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}
