import { Avatar, Button, Switch, Tabs, TabsList, TabsTrigger, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { FileText, Info, UsersRound, X } from "@motivera/ui/icons";
import { Link2, Pin } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Conversation, useChat, useSignedUrls } from "../lib/chat";
import { supabase } from "../lib/supabase";
import { downloadFile, viewable } from "./chat-files";
import { type ChatFile, UNKNOWN_PERSON, clock, dayLabel, fileSize, linkParts } from "./chat-format";
import { GroupManage } from "./chat-group";
import { WithStatus } from "./chat-status";

interface SharedFile extends ChatFile {
  message_id: string;
  thread_id: string | null;
  author_name: string | null;
  created_at: string;
}
interface SharedLink {
  message_id: string;
  thread_id: string | null;
  body: string;
  author_name: string | null;
  created_at: string;
}
export interface PinnedMessage {
  id: string;
  author_name: string | null;
  body: string | null;
}

/** Members, files, links, pins and settings, beside the conversation. */
export function InfoPanel({
  chat,
  pins,
  version,
  onClose,
  onLeft,
  onJump,
  onPerson,
  onView,
}: {
  chat: Conversation;
  pins: PinnedMessage[];
  /** Changes when messages do, so the lists are read again. */
  version: string;
  onClose: () => void;
  onLeft: () => void;
  /** `thread` is set when the message is a reply in one. */
  onJump: (id: string, thread?: string | null) => void;
  onPerson: (userId: string) => void;
  onView: (files: ChatFile[], path: string) => void;
}) {
  const { reload } = useChat();
  const [tab, setTab] = useState("people");
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<SharedFile[] | null>();
  const [links, setLinks] = useState<SharedLink[] | null>();
  const close = useRef<HTMLButtonElement>(null);
  const avatar = useSignedUrls(
    "avatars",
    chat.members.map((m) => m.avatar_path),
  );
  useEffect(() => close.current?.focus(), []);

  const load = useCallback(async () => {
    if (tab !== "files" && tab !== "links") return;
    const { data, error } = await supabase.rpc(
      tab === "files" ? "chat_files_of" : "chat_links_of",
      {
        p_conversation_id: chat.id,
      },
    );
    if (tab === "files") setFiles(error ? null : ((data ?? []) as SharedFile[]));
    else setLinks(error ? null : ((data ?? []) as SharedLink[]));
  }, [tab, chat.id]);
  useEffect(() => void load(), [load, version]);

  // Both are this person's own settings of the conversation.
  async function set(rpc: "chat_mute" | "chat_pin_chat", args: object) {
    setBusy(true);
    const { error } = await supabase.rpc(rpc, { p_conversation_id: chat.id, ...args });
    if (!error) await reload();
    setBusy(false);
    if (error) toast.error(t("İşlem yapılamadı, yeniden deneyin"));
  }
  const when = (iso: string) => `${dayLabel(iso)} ${clock(iso)}`;
  const note = (text: string) => <p className="py-3 text-sm text-foreground-muted">{text}</p>;
  const waiting = (list: unknown[] | null | undefined, empty: string) =>
    list === undefined
      ? note(t("Yükleniyor…"))
      : list === null
        ? note(t("Liste yüklenemedi."))
        : list.length === 0 && note(empty);
  const jumpTo = (id: string, thread?: string | null) => (
    <Button variant="link" size="sm" className="h-auto" onClick={() => onJump(id, thread)}>
      {t("Mesaja git")}
    </Button>
  );
  const title = chat.direct ? t("Sohbet bilgisi") : t("Grup bilgisi");
  return (
    <aside
      aria-label={title}
      onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && onClose()}
      // Docks at the same width as the reply thread.
      className="absolute inset-y-0 right-0 z-20 flex w-full flex-col border-border bg-background shadow-(--shadow-pop) sm:w-[24rem] sm:border-l 2xl:static 2xl:shrink-0 2xl:shadow-none"
    >
      <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
        <h2 className="font-heading text-[0.9375rem] font-semibold">{title}</h2>
        <Button ref={close} variant="ghost" size="icon" aria-label={t("Kapat")} onClick={onClose}>
          <X />
        </Button>
      </div>
      <Tabs value={tab} onValueChange={setTab} className="px-3 pt-2">
        <TabsList className="grid w-full grid-cols-4">
          {(
            [
              ["people", chat.direct ? t("Kişiler") : t("Grup"), chat.direct ? Info : UsersRound],
              ["files", t("Dosyalar"), FileText],
              ["links", t("Bağlantılar"), Link2],
              ["pins", t("Sabitler"), Pin],
            ] as const
          ).map(([value, label, Icon]) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-auto flex-col gap-1 px-1 py-1.5 text-xs"
            >
              <Icon aria-hidden className="size-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {tab === "people" &&
          (chat.direct ? (
            <ul>
              {chat.members.map((m) => (
                <li key={m.user_id}>
                  <button
                    type="button"
                    onClick={() => onPerson(m.user_id)}
                    className="flex w-full items-center gap-3 rounded-control p-2 text-left hover:bg-surface-muted"
                  >
                    <WithStatus id={m.user_id}>
                      <Avatar
                        name={m.name ?? UNKNOWN_PERSON}
                        id={m.user_id}
                        size={34}
                        src={avatar(m.avatar_path)}
                      />
                    </WithStatus>
                    <span className="flex min-w-0 flex-col pl-1">
                      <span className="truncate text-sm font-medium">
                        {m.name ?? UNKNOWN_PERSON}
                      </span>
                      <span className="truncate text-xs text-foreground-muted">{m.detail}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <GroupManage chat={chat} onLeft={onLeft} onPerson={onPerson} />
          ))}
        {tab === "files" && (
          <>
            {waiting(files, t("Bu sohbette dosya paylaşılmadı."))}
            <ul className="flex flex-col gap-1">
              {files?.map((f) => (
                <li key={f.path} className="flex items-center gap-3 py-1">
                  <FileText aria-hidden className="size-5 shrink-0 text-foreground-muted" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <button
                      type="button"
                      onClick={() =>
                        viewable(f) ? onView(files.filter(viewable), f.path) : void downloadFile(f)
                      }
                      className="truncate text-left text-sm font-medium hover:underline"
                    >
                      {f.name}
                    </button>
                    <span className="truncate text-xs text-foreground-muted">
                      {fileSize(f.size)} · {f.author_name ?? UNKNOWN_PERSON} · {when(f.created_at)}
                    </span>
                  </span>
                  {jumpTo(f.message_id, f.thread_id)}
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === "links" && (
          <>
            {waiting(links, t("Bu sohbette bağlantı paylaşılmadı."))}
            <ul className="flex flex-col gap-1">
              {links?.flatMap((l) =>
                linkParts(l.body)
                  .filter((p) => p.href)
                  .map((p, i) => (
                    <li key={`${l.message_id}-${i}`} className="flex items-center gap-3 py-1">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <a
                          href={p.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate text-sm font-medium text-primary hover:underline"
                        >
                          {p.text}
                        </a>
                        <span className="truncate text-xs text-foreground-muted">
                          {l.author_name ?? UNKNOWN_PERSON} · {when(l.created_at)}
                        </span>
                      </span>
                      {jumpTo(l.message_id, l.thread_id)}
                    </li>
                  )),
              )}
            </ul>
          </>
        )}
        {tab === "pins" && (
          <>
            {pins.length === 0 && note(t("Sabitlenen mesaj yok."))}
            <ul className="flex flex-col gap-1">
              {pins.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-1">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="line-clamp-2 text-sm break-words">{p.body ?? t("Dosya")}</span>
                    <span className="truncate text-xs text-foreground-muted">
                      {p.author_name ?? UNKNOWN_PERSON}
                    </span>
                  </span>
                  {jumpTo(p.id)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
        <label className="flex items-center justify-between gap-4 text-sm font-medium">
          {t("Sessize al")}
          <Switch
            checked={chat.muted}
            disabled={busy}
            aria-label={t("Sessize al")}
            onCheckedChange={(on) => void set("chat_mute", { p_muted: on })}
          />
        </label>
        <label className="flex items-center justify-between gap-4 text-sm font-medium">
          {t("Sohbeti üste sabitle")}
          <Switch
            checked={!!chat.pinned}
            disabled={busy}
            aria-label={t("Sohbeti üste sabitle")}
            onCheckedChange={(on) => void set("chat_pin_chat", { p_on: on })}
          />
        </label>
      </div>
    </aside>
  );
}
