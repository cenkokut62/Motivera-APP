import { t } from "@motivera/ui/i18n";
import { Button, Dialog, DialogContent, Field, Input, cn, toast } from "@motivera/ui";
import { ChartColumn, Check, Plus, Trash2 } from "@motivera/ui/icons";
import { useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { own } from "./payroll-section";

/** What chat_polls_of says about one poll; the question is the message's text. */
export interface Poll {
  message_id: string;
  options: string[];
  counts: number[];
  mine: number | null;
}

export function PollBox({ poll, onDone }: { poll: Poll; onDone: () => void }) {
  const total = poll.counts.reduce((sum, n) => sum + n, 0);
  async function vote(choice: number) {
    const { error } = await supabase.rpc("chat_vote", {
      p_message_id: poll.message_id,
      // The same option again takes the vote back.
      p_choice: poll.mine === choice ? null : choice,
    });
    if (error) return void toast.error(t("Oyunuz kaydedilemedi"));
    onDone();
  }
  return (
    <div className="flex w-80 max-w-full flex-col gap-1.5 rounded-control border border-border p-2.5 text-xs">
      {poll.options.map((label, i) => (
        <button
          key={label}
          type="button"
          aria-pressed={poll.mine === i}
          onClick={() => void vote(i)}
          className={cn(
            "relative flex w-full justify-between gap-3 overflow-hidden rounded-control border border-border px-3 py-1.5 text-left",
            "hover:border-primary/60 aria-pressed:border-primary",
          )}
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 bg-accent-soft transition-[width] motion-reduce:transition-none"
            style={{ width: `${total ? ((poll.counts[i] ?? 0) / total) * 100 : 0}%` }}
          />
          <span className="relative flex min-w-0 flex-1 items-center gap-1.5 break-words">
            {poll.mine === i && <Check aria-hidden className="size-3.5 shrink-0 text-primary" />}
            {label}
          </span>
          <span className="relative tabular-nums">{poll.counts[i] ?? 0}</span>
        </button>
      ))}
      <span className="flex items-center gap-1.5 text-foreground-muted">
        <ChartColumn aria-hidden className="size-3.5" />
        {t("{count} oy", { count: total })}
      </span>
    </div>
  );
}

export function NewPollDialog({
  conversationId,
  thread,
  direct,
  onClose,
  onDone,
}: {
  conversationId: string;
  thread?: string;
  /** With two people the totals give the other vote away. */
  direct: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  // One id for this poll, so a retry after a lost answer does not post it twice.
  const id = useRef(crypto.randomUUID());
  const ready = question.trim() !== "" && options.filter((o) => o.trim()).length >= 2;
  async function save() {
    if (!ready) return;
    setBusy(true);
    const { error } = await supabase.rpc("chat_poll_create", {
      p_conversation_id: conversationId,
      p_id: id.current,
      p_question: question,
      p_options: options,
      p_thread: thread ?? null,
    });
    setBusy(false);
    if (error)
      return void toast.error(error.code === "22023" ? error.message : t("Anket başlatılamadı"));
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ChartColumn}
        title={t("Anket başlat")}
        description={
          direct
            ? t("Herkes bir seçeneğe oy verir.")
            : t("Herkes bir seçeneğe oy verir. Kimin neyi seçtiği gösterilmez.")
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="chat-poll" disabled={busy || !ready}>
              {t("Anketi gönder")}
            </Button>
          </>
        }
      >
        <form id="chat-poll" onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label={t("Soru")}>
            {(p) => (
              <Input
                {...p}
                value={question}
                maxLength={4000}
                onChange={(e) => setQuestion(e.target.value)}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">{t("Seçenekler")}</legend>
            {options.map((value, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  aria-label={t("{n}. seçenek", { n: i + 1 })}
                  value={value}
                  maxLength={100}
                  onChange={(e) =>
                    setOptions(options.map((o, at) => (at === i ? e.target.value : o)))
                  }
                />
                {options.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{n}. seçeneği kaldır", { n: i + 1 })}
                    onClick={() => setOptions(options.filter((_, at) => at !== i))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
            {options.length < 10 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => setOptions([...options, ""])}
              >
                <Plus />
                {t("Seçenek ekle")}
              </Button>
            )}
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
