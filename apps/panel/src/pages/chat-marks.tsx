import { t } from "@motivera/ui/i18n";
import { AvatarStack, Button, Dialog, DialogContent, cn, toast } from "@motivera/ui";
import { Check, Pin } from "lucide-react";
import { useState } from "react";
import { type Conversation, conversationName, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { type ChatMessage, FILE_TYPES, extension } from "./chat-format";
import { ChatIcon } from "./chat-thread";

/** What chat_marks_of says about one message. */
export interface Mark {
  message_id: string;
  important: boolean;
  forwarded: boolean;
  pinned: boolean;
  saved: boolean;
  acked: boolean;
  ack_count: number | null;
  ack_total: number | null;
  ack_users: string[] | null;
}
export interface PinnedMessage {
  id: string;
  author_name: string | null;
  body: string | null;
}
/** The saved list listens for this: saving is private, so no realtime event comes. */
export const SAVED_CHANGED = "motivera-chat-saved";

/** At most three pins; a click goes to the shown one and moves on to the next. */
export function PinBar({ pins, onJump }: { pins: PinnedMessage[]; onJump: (id: string) => void }) {
  const [at, setAt] = useState(0);
  const index = at % Math.max(1, pins.length);
  const pin = pins[index];
  if (!pin) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onJump(pin.id);
        setAt(index + 1);
      }}
      className="flex shrink-0 items-center gap-2 border-b border-border bg-surface-muted/60 px-5 py-2 text-left text-xs hover:bg-surface-muted"
    >
      <Pin aria-hidden className="size-3.5 shrink-0 text-primary" />
      <span className="sr-only">{t("Sabitlenen mesaj")}</span>
      {pin.author_name && (
        <span className="shrink-0 font-medium whitespace-nowrap">{pin.author_name}</span>
      )}
      <span className="min-w-0 flex-1 truncate text-foreground-muted">
        {pin.body ?? t("Dosya")}
      </span>
      {pins.length > 1 && (
        <span className="shrink-0 text-foreground-muted tabular-nums">
          {index + 1} / {pins.length}
        </span>
      )}
    </button>
  );
}

export function Ack({
  mark,
  people,
  mine,
  onAck,
}: {
  mark: Mark;
  /** Who has confirmed, in order. */
  people: { id: string; name: string; src?: string }[];
  mine: boolean;
  onAck: () => void;
}) {
  return (
    <span className={cn("flex flex-wrap items-center gap-2 text-xs", mine && "justify-end")}>
      {!mine &&
        (mark.acked ? (
          <span className="flex items-center gap-1 font-medium">
            <Check aria-hidden className="size-3.5 text-primary" />
            {t("Okudunuz")}
          </span>
        ) : (
          <Button size="sm" onClick={onAck}>
            <Check />
            {t("Okudum")}
          </Button>
        ))}
      <AvatarStack people={people} size={22} />
      <span className="text-foreground-muted">
        {t("{count} / {total} kişi onayladı", {
          count: mark.ack_count ?? 0,
          total: mark.ack_total ?? 0,
        })}
      </span>
    </span>
  );
}

/** Sends a copy to another conversation: the text and its files, never who wrote it or where. */
export function ForwardDialog({
  message,
  onClose,
}: {
  message: ChatMessage | null;
  onClose: () => void;
}) {
  const panel = usePanel();
  const { conversations, reload } = useChat();
  const [busy, setBusy] = useState(false);
  const url = useSignedUrls(
    "avatars",
    (conversations ?? []).flatMap((c) => (c.direct ? c.members.map((m) => m.avatar_path) : [])),
  );
  const targets = (conversations ?? []).filter(
    (c) =>
      !(c.send_admins_only && !c.manageable) &&
      !(c.direct && !c.members.some((m) => m.user_id !== panel.userId && m.active)),
  );

  async function copy(target: Conversation, m: ChatMessage) {
    const files = [];
    // A message's files stay with its conversation, so each one is uploaded again.
    for (const f of m.files ?? []) {
      const bucket = supabase.storage.from("chat-files");
      const { data, error } = await bucket.download(f.path);
      if (error) return false;
      // The stored path always has the extension; the shown name may have been cut.
      const ext = extension(f.path);
      const path = `${panel.tenantId}/${target.id}/${crypto.randomUUID()}.${ext}`;
      const up = await bucket.upload(path, data, { contentType: FILE_TYPES[ext] });
      if (up.error) return false;
      files.push({ path, name: f.name });
    }
    const { error } = await supabase.rpc("chat_send", {
      p_conversation_id: target.id,
      p_id: crypto.randomUUID(),
      p_body: m.body,
      p_files: files,
      p_mentions: [],
      p_forwarded: true,
    });
    return !error;
  }
  async function send(target: Conversation) {
    if (!message) return;
    setBusy(true);
    const ok = await copy(target, message);
    setBusy(false);
    if (!ok) return void toast.error(t("Mesaj iletilemedi, yeniden deneyin"));
    toast.success(t("Mesaj iletildi"));
    onClose();
    void reload();
  }

  return (
    <Dialog open={message !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={t("Mesajı ilet")}>
        <ul className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {targets.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void send(c)}
                className="flex w-full items-center gap-3 rounded-control px-2 py-2 text-left text-sm hover:bg-surface-muted disabled:opacity-60"
              >
                <ChatIcon chat={c} me={panel.userId} url={url} size={32} />
                <span className="truncate">{conversationName(c, panel.userId)}</span>
              </button>
            </li>
          ))}
        </ul>
        {busy && <p className="text-xs text-foreground-muted">{t("İletiliyor…")}</p>}
      </DialogContent>
    </Dialog>
  );
}
