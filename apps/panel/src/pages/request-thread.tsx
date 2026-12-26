import { t } from "@motivera/ui/i18n";
import { Alert, Avatar, Button, Textarea, cn } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useWaitingChanged } from "../lib/waiting";
import { own } from "./payroll-section";
import { dateTime } from "./request-view";

interface Message {
  id: string;
  author_name: string;
  mine: boolean;
  body: string;
  created_at: string;
}

/** The conversation on one request; a new message arrives with its notification. */
export function useMessages(runId: string | undefined) {
  const [messages, setMessages] = useState<Message[]>([]);
  const load = useCallback(() => {
    if (!runId) return;
    supabase
      .rpc("request_messages", { p_run_id: runId })
      .then(({ data }) => setMessages((data as Message[] | null) ?? []));
  }, [runId]);
  useEffect(load, [load]);
  useWaitingChanged(load);
  return { messages, reload: load };
}

export function Thread({
  runId,
  messages,
  onSent,
  canWrite,
}: {
  runId: string;
  messages: Message[];
  canWrite: boolean;
  onSent: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  // The thread on screen is read: its notice is cleared, so that the next message sends a new one. A notice
  // still unread here means messages arrived without a reload.
  useEffect(() => {
    supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("run_id", runId)
      .eq("kind", "request_message")
      .is("read_at", null)
      .select("id")
      .then(({ data }) => {
        if (data?.length) onSent();
      });
  }, [runId, messages, onSent]);

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const { error: e } = await supabase.rpc("send_request_message", {
      p_run_id: runId,
      p_body: text,
    });
    setBusy(false);
    if (e) return setError(t("Mesaj gönderilemedi. Tekrar deneyin."));
    setError(undefined);
    setText("");
    onSent();
  }

  return (
    <div className="flex flex-col gap-4">
      {messages.length === 0 && (
        <p className="text-sm text-foreground-muted">{t("Henüz yazışma yok.")}</p>
      )}
      {messages.map((m) => (
        <div
          key={m.id}
          className={cn("flex items-end gap-3 text-sm", m.mine && "flex-row-reverse")}
        >
          <Avatar name={m.author_name} id={m.author_name} size={32} />
          <div className={cn("flex max-w-[75%] flex-col gap-1", m.mine && "items-end")}>
            <span className="text-xs text-foreground-muted">
              {m.author_name} · {dateTime.format(new Date(m.created_at))}
            </span>
            <span
              className={cn(
                "rounded-2xl px-4 py-2.5 break-words whitespace-pre-line",
                m.mine ? "bg-primary text-primary-foreground" : "bg-surface-muted",
              )}
            >
              {m.body}
            </span>
          </div>
        </div>
      ))}
      {error && <Alert tone="danger">{error}</Alert>}
      {canWrite && (
        <form onSubmit={own(send)} className="flex items-end gap-3">
          <Textarea
            className="min-w-0 flex-1"
            rows={2}
            maxLength={1000}
            value={text}
            aria-label={t("Mesajınız")}
            placeholder={t("Mesajınız")}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" disabled={busy || !text.trim()}>
            {t("Gönder")}
          </Button>
        </form>
      )}
      <p className="text-xs text-foreground-muted">
        {t("Yazışmayı talebi açan ve onaylayıcılar görür.")}
      </p>
    </div>
  );
}
