import { dateLocale, t } from "@motivera/ui/i18n";
import { contentProblem } from "@motivera/shared";
import {
  Alert,
  Avatar,
  AvatarStack,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
  toast,
  TypingLine,
} from "@motivera/ui";
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  Check,
  Copy,
  EllipsisVertical,
  Eye,
  FileText,
  CalendarClock,
  CircleCheck,
  Info,
  MessageSquareMore,
  Paperclip,
  PartyPopper,
  Pencil,
  Reply,
  SendHorizontal,
  Trash2,
  UsersRound,
  X,
} from "@motivera/ui/icons";
import { Bookmark, Forward, MailOpen, Pin, TriangleAlert } from "lucide-react";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";
import { type Conversation, conversationName, useChat, useSignedUrls } from "../lib/chat";
import { holdWatching } from "../lib/chat-sound";
import { WithStatus, lastSeenLabel, useStatus } from "./chat-status";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  type ChatFile,
  type ChatMessage,
  FILE_TYPES,
  MAX_FILES,
  UNKNOWN_PERSON,
  clock,
  dayLabel,
  eventText,
  extension,
  fileProblem,
  fileSize,
  linkParts,
  mergeLatest,
  micros,
} from "./chat-format";
import {
  Ack,
  ForwardDialog,
  type Mark,
  PinBar,
  type PinnedMessage,
  SAVED_CHANGED,
} from "./chat-marks";
import { type Card, CardBox, type CardKind, QuickReplies, ShareDialog } from "./chat-cards";
import { RecordViewer } from "./chat-viewer";
import { FileViewer, downloadFile, viewable } from "./chat-files";
import { InfoPanel } from "./chat-info";
import { PersonCard } from "./chat-person";
import { draftOf, setDraft } from "./chat-drafts";
import { ScheduleDialog, morningOf, scheduleMessage } from "./chat-later";
import { CommandList, type CommandName, matchCommands } from "./chat-commands";
import { NewPollDialog, type Poll, PollBox } from "./chat-polls";
import { MessageTasks, type MessageTask, NewTaskDialog, RemindDialog } from "./chat-tasks";
import { ALL, mentionAt, mentionIds, mentionMatches, mentionParts } from "./chat-mention";
import { MentionList, type Offer } from "./chat-mention-list";

const PAGE = 50;
const MAX_PAGE = 200;
/** Messages of one person within five minutes read as one block. */
const BLOCK = 5 * 60 * 1e6;
/** "@herkes": everybody in a group. */
const EVERYONE = t("herkes");

/** Sent from this tab and not confirmed yet. */
interface Pending {
  id: string;
  body: string;
  replyTo: ChatMessage | null;
  files: ChatFile[];
  mentions: string[];
  important: boolean;
  failed: string | null;
}
interface Attachment {
  id: string;
  file: File;
  path: string | null;
}

export function ChatIcon({
  chat,
  me,
  url,
  size = 40,
}: {
  chat: Conversation;
  me: string;
  url: (path: string | null | undefined) => string | undefined;
  size?: number;
}) {
  const other = chat.direct ? chat.members.find((m) => m.user_id !== me) : undefined;
  const photo = useSignedUrls("chat-files", [chat.photo_path]);
  if (photo(chat.photo_path))
    return (
      <img
        src={photo(chat.photo_path)}
        alt=""
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  if (chat.direct)
    return (
      <WithStatus id={other?.user_id}>
        <Avatar
          name={conversationName(chat, me)}
          id={other?.user_id ?? chat.id}
          size={size}
          src={url(other?.avatar_path)}
        />
      </WithStatus>
    );
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full bg-accent-soft text-on-accent-soft [&_svg]:size-[1.125rem]"
      style={{ width: size, height: size }}
    >
      <UsersRound />
    </span>
  );
}

/** One open conversation. Mount with key={chat.id}. */
export function ChatThread({
  chat,
  target,
  onLeft,
  root,
  onClose,
}: {
  chat: Conversation;
  /** A message to show, from the search. */
  target: string | null;
  onLeft: () => void;
  /** Set for a reply thread: the same view on its first message and the replies. */
  root?: string;
  onClose?: () => void;
}) {
  const panel = usePanel();
  const { listen, dismiss, reload } = useChat();
  const me = panel.userId;
  const [messages, setMessages] = useState<ChatMessage[]>();
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [info, setInfo] = useState(false);
  const infoButton = useRef<HTMLButtonElement>(null);
  const [person, setPerson] = useState<string | null>(null);
  // The open file and the list the arrows walk through.
  const [viewer, setViewer] = useState<{ files: ChatFile[]; path: string } | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [away, setAway] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  // Where the person had stopped reading when the conversation was opened.
  const [readUntil] = useState(() =>
    !root && chat.unread > 0
      ? micros(chat.members.find((m) => m.user_id === me)?.last_read_at ?? chat.last_message_at)
      : null,
  );
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const heightBefore = useRef<number | null>(null);
  const loaded = useRef<ChatMessage[]>([]);
  const loadingOlder = useRef(false);
  const marked = useRef<string | null>(null);
  const asked = useRef(0);

  const show = useCallback((list: ChatMessage[]) => {
    loaded.current = list;
    setMessages(list);
    setPending((p) => p.filter((x) => !list.some((m) => m.id === x.id)));
  }, []);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [pins, setPins] = useState<PinnedMessage[]>([]);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [tasks, setTasks] = useState<MessageTask[]>([]);
  const [reminders, setReminders] = useState<{ message_id: string; remind_at: string }[]>([]);
  const [reminding, setReminding] = useState<ChatMessage | null>(null);
  const [assigning, setAssigning] = useState<ChatMessage | null>(null);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [command, setCommand] = useState<CardKind | "poll" | "task" | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [viewing, setViewing] = useState<string>();
  const viewed = cards.find((x) => x.message_id === viewing && x.info);
  const closeViewer = useCallback(() => setViewing(undefined), []);
  const [threads, setThreads] = useState<Replies[]>([]);
  const [thread, setThread] = useState<{ root: string; target: string | null } | null>(null);
  const loadThreads = useCallback(async () => {
    if (root) return;
    const { data } = await supabase.rpc("chat_threads_of", {
      p_conversation_id: chat.id,
      p_since: loaded.current[0]?.created_at ?? "-infinity",
    });
    if (data) setThreads(data as Replies[]);
  }, [chat.id, root]);
  const loadMarks = useCallback(async () => {
    const [marked, pinned, assigned, waiting, voted, shared] = await Promise.all([
      supabase.rpc("chat_marks_of", {
        p_conversation_id: chat.id,
        p_since: loaded.current[0]?.created_at ?? "-infinity",
      }),
      supabase.rpc("chat_pins", { p_conversation_id: chat.id }),
      supabase.rpc("chat_tasks_of", { p_conversation_id: chat.id }),
      supabase.rpc("chat_reminders_of", { p_conversation_id: chat.id }),
      supabase.rpc("chat_polls_of", { p_conversation_id: chat.id }),
      supabase.rpc("chat_cards_of", { p_conversation_id: chat.id }),
    ]);
    if (shared.data) setCards(shared.data as Card[]);
    if (voted.data) setPolls(voted.data as Poll[]);
    if (assigned.data) setTasks(assigned.data as MessageTask[]);
    if (waiting.data) setReminders(waiting.data as typeof reminders);
    if (marked.data) setMarks(marked.data as Mark[]);
    if (pinned.data) setPins(pinned.data as PinnedMessage[]);
  }, [chat.id]);
  const loadReactions = useCallback(async () => {
    const { data } = await supabase.rpc("chat_reactions_of", {
      p_conversation_id: chat.id,
      p_since: loaded.current[0]?.created_at ?? "-infinity",
    });
    if (data) setReactions(data as Reaction[]);
  }, [chat.id]);
  const fetchPage = useCallback(
    async (limit: number, before: string | null) => {
      const { data, error } = root
        ? await supabase.rpc("chat_thread_of", { p_root: root })
        : await supabase.rpc("chat_messages_of", {
            p_conversation_id: chat.id,
            p_before: before,
            p_limit: limit,
          });
      // A thread comes whole and oldest first; a page of the conversation newest first.
      if (error) return null;
      return root ? (data as ChatMessage[]).toReversed() : (data as ChatMessage[]);
    },
    [chat.id, root],
  );

  /** The newest messages again, as many as are on screen (at most one large page). */
  const refresh = useCallback(async () => {
    const limit = Math.min(MAX_PAGE, Math.max(PAGE, loaded.current.length));
    const turn = ++asked.current;
    const page = await fetchPage(limit, null);
    // A later request already brought newer messages.
    if (turn !== asked.current) return;
    if (!page) return setFailed(loaded.current.length === 0);
    setFailed(false);
    if (root) show(page.toReversed());
    else {
      if (loaded.current.length === 0) setMore(page.length === limit);
      const next = mergeLatest(loaded.current, page, limit);
      if (next.length < loaded.current.length) setMore(true);
      show(next);
    }
    void loadReactions();
    void loadMarks();
    void loadThreads();
  }, [fetchPage, show, loadReactions, loadMarks, loadThreads, root]);

  const older = useCallback(
    async (limit = PAGE) => {
      const first = loaded.current[0];
      if (!first || loadingOlder.current) return false;
      loadingOlder.current = true;
      const page = await fetchPage(limit, first.created_at);
      loadingOlder.current = false;
      if (!page) return false;
      heightBefore.current = scroller.current?.scrollHeight ?? null;
      setMore(page.length === limit);
      show([...page.reverse(), ...loaded.current]);
      void loadReactions();
      void loadMarks();
      void loadThreads();
      return page.length === limit;
    },
    [fetchPage, show, loadReactions, loadMarks, loadThreads],
  );

  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    if (!root) dismiss(chat.id);
  }, [chat.id, dismiss, root]);
  useEffect(() => (root ? undefined : holdWatching(chat.id)), [chat.id, root]);
  const status = useStatus();

  useEffect(
    () =>
      listen((e) => {
        if (e.type === "resync") return void refresh();
        if (e.conversation !== chat.id) return;
        if (e.type === "message" || e.type === "edit" || e.type === "change") void refresh();
        // Reading a thread elsewhere changes its "new" number here.
        if (e.type === "read" && e.user === me) void loadThreads();
        if (e.type === "ack") void loadMarks();
        if (e.type === "typing" && e.user && e.user !== me)
          setTyping((t) => ({ ...t, [e.user!]: Date.now() }));
        if (e.type === "message" && e.user) setTyping((t) => ({ ...t, [e.user!]: 0 }));
      }),
    [listen, refresh, loadMarks, loadThreads, chat.id, me],
  );
  // A typing sign goes away on its own.
  useEffect(() => {
    if (!Object.values(typing).some(Boolean)) return;
    const t = setTimeout(
      () =>
        setTyping((all) =>
          Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < 4500)),
        ),
      1500,
    );
    return () => clearTimeout(t);
  }, [typing]);

  // Stay at the newest message; keep the place when older ones are put on top.
  // The browser's own scroll anchoring is off: it would move the list a second time (Safari has none).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (heightBefore.current !== null) {
      el.scrollTop += el.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
    // Marks, pins and reactions arrive after the messages and change the height.
  }, [messages, pending, typing, marks, pins, reactions, threads, tasks, polls, cards]);

  // Read once the newest message is really on screen.
  const newest = messages?.at(-1);
  const markRead = useCallback(async () => {
    const last = loaded.current.at(-1);
    if (!last || !atBottom.current || document.visibilityState !== "visible") return;
    if (marked.current === last.id) return;
    marked.current = last.id;
    const { error } = root
      ? await supabase.rpc("chat_thread_read", { p_root: root })
      : await supabase.rpc("chat_mark_read", {
          p_conversation_id: chat.id,
          p_at: last.created_at,
        });
    if (error) marked.current = null;
  }, [chat.id, root]);
  useEffect(() => void markRead(), [markRead, newest?.id]);
  useEffect(() => {
    const again = () => void markRead();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [markRead]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setAway(!atBottom.current);
    if (atBottom.current) void markRead();
    if (el.scrollTop < 120 && more) void older();
  }
  function toBottom() {
    atBottom.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }

  const opener = useRef<HTMLElement | null>(null);
  const openThread = useCallback((id: string, to: string | null = null) => {
    opener.current = document.activeElement as HTMLElement | null;
    setInfo(false);
    setThread({ root: id, target: to });
  }, []);
  function closeThread() {
    setThread(null);
    opener.current?.focus();
  }

  const jump = useCallback(
    async (id: string) => {
      if (root && !loaded.current.some((m) => m.id === id))
        return void toast(t("Mesaj çok eski ya da silinmiş, buradan gösterilemiyor"));
      if (!root && !loaded.current.some((m) => m.id === id)) {
        const { data } = await supabase.rpc("chat_root", { p_message_id: id });
        if (data) return openThread(data as string, id);
      }
      // shortcut: looks back at most 2,000 messages.
      for (let i = 0; i < 10 && !loaded.current.some((m) => m.id === id); i++)
        if (!(await older(MAX_PAGE))) break;
      if (!loaded.current.some((m) => m.id === id))
        return void toast(t("Mesaj çok eski ya da silinmiş, buradan gösterilemiyor"));
      atBottom.current = false;
      setHighlight(id);
      requestAnimationFrame(() => {
        // The first message of a thread is on screen twice; each view scrolls its own.
        scroller.current?.querySelector(`#mesaj-${id}`)?.scrollIntoView({ block: "center" });
        // No scroll event comes when the message was already in view.
        const el = scroller.current;
        if (!el) return;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        setAway(!atBottom.current);
      });
      setTimeout(() => setHighlight(null), 2000);
    },
    [older, root, openThread],
  );
  const ready = messages !== undefined;
  useEffect(() => {
    if (ready && target) void jump(target);
  }, [ready, target, jump]);

  async function deliver(p: Pending) {
    setPending((all) => [...all.filter((x) => x.id !== p.id), { ...p, failed: null }]);
    const { error } = await supabase.rpc("chat_send", {
      p_conversation_id: chat.id,
      p_id: p.id,
      p_body: p.body,
      p_reply_to: p.replyTo?.id ?? null,
      p_files: p.files.map((f) => ({ path: f.path, name: f.name })),
      p_mentions: p.mentions,
      p_important: p.important,
      ...(root && { p_thread: root }),
    });
    if (error)
      return setPending((all) =>
        all.map((x) =>
          x.id === p.id
            ? { ...x, failed: error.code === "22023" ? error.message : t("Gönderilemedi") }
            : x,
        ),
      );
    await refresh();
    void reload();
  }
  async function mark(rpc: "chat_pin" | "chat_save" | "chat_ack", args: object, failure: string) {
    const { error } = await supabase.rpc(rpc, args);
    if (error) return void toast.error(failure);
    await loadMarks();
    if (rpc === "chat_save") window.dispatchEvent(new Event(SAVED_CHANGED));
  }
  function send(body: string, files: ChatFile[], mentions: string[], important: boolean) {
    atBottom.current = true;
    const id = crypto.randomUUID();
    void deliver({ id, body, replyTo, files, mentions, important, failed: null });
    setReplyTo(null);
  }
  async function saveEdit(body: string) {
    if (!editing) return true;
    const { error } = await supabase.rpc("chat_edit", { p_message_id: editing.id, p_body: body });
    if (error) {
      toast.error(error.code === "22023" ? error.message : t("Mesaj değiştirilemedi"));
      return false;
    }
    setEditing(null);
    await refresh();
    return true;
  }
  async function remove(m: ChatMessage) {
    setDeleting(null);
    const { error } = await supabase.rpc("chat_delete", { p_message_id: m.id });
    if (error) return toast.error(t("Mesaj silinemedi, yeniden deneyin"));
    if (replyTo?.id === m.id) setReplyTo(null);
    if (editing?.id === m.id) setEditing(null);
    await refresh();
    void reload();
  }

  const avatar = useSignedUrls(
    "avatars",
    chat.members.map((m) => m.avatar_path),
  );
  const fileUrl = useSignedUrls(
    "chat-files",
    (messages ?? []).flatMap((m) =>
      (m.files ?? []).filter((f) => f.mime.startsWith("image/")).map((f) => f.path),
    ),
  );
  const others = chat.members.filter((m) => m.user_id !== me);
  const name = conversationName(chat, me);
  const closed = chat.direct && !others.some((m) => m.active);
  const otherStatus = chat.direct ? status(others[0]?.user_id) : null;
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const offline = chat.direct && !root && !otherStatus;
  useEffect(() => {
    if (!offline) return;
    void supabase.rpc("chat_last_seen", { p_conversation_id: chat.id }).then(({ data }) => {
      setSeenAt(data as string | null);
    });
  }, [chat.id, offline]);
  const seen = offline && seenAt ? lastSeenLabel(seenAt) : null;
  const readOnly = chat.send_admins_only && !chat.manageable;
  const mentionNames = [
    ...chat.members.flatMap((m) => (m.name ? [m.name] : [])),
    ...(chat.direct ? [] : [EVERYONE]),
  ];
  const writing = others.filter((m) => Date.now() - (typing[m.user_id] ?? 0) < 4500);
  const lastMine = messages?.findLast((m) => m.author_id === me && !m.event && !m.deleted);
  const divider =
    readUntil === null
      ? undefined
      : messages?.find((m) => m.author_id !== me && !m.event && micros(m.created_at) > readUntil);

  // Replies are counted in chat.unread but are not below in this list.
  const unreadThreads = threads.filter((x) => x.unread > 0);
  const below = chat.unread - unreadThreads.reduce((sum, x) => sum + x.unread, 0);

  function receipt(m: ChatMessage) {
    const readers = others.filter((o) => micros(o.last_read_at) >= micros(m.created_at));
    if (readers.length === 0) return t("Gönderildi");
    if (chat.direct) return t("Okundu");
    return readers.length === others.length
      ? t("Herkes okudu")
      : t("{count} kişi okudu", { count: readers.length });
  }

  const self = chat.members.find((x) => x.user_id === panel.userId);
  const view = (
    <section
      aria-label={root ? t("Yanıt dizisi") : name}
      // Menus, dialogs and the writing box take their own Escape first.
      onKeyDown={(e) => root && e.key === "Escape" && !e.defaultPrevented && onClose?.()}
      className={cn(
        "flex min-h-0 min-w-0 flex-col",
        // Over the conversation on narrow screens, beside it where both fit.
        root
          ? "absolute inset-y-0 right-0 z-20 w-full border-border bg-background shadow-(--shadow-pop) sm:w-[24rem] sm:border-l 2xl:static 2xl:shrink-0 2xl:shadow-none"
          : "flex-1",
      )}
    >
      {root ? (
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
          <h3 className="font-heading text-[0.9375rem] font-semibold">{t("Yanıt dizisi")}</h3>
          <Button variant="ghost" size="icon" aria-label={t("Diziyi kapat")} onClick={onClose}>
            <X />
          </Button>
        </header>
      ) : (
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-3 sm:px-5">
          <Button asChild variant="ghost" size="icon" className="lg:hidden">
            <Link to={`/${panel.slug}/sohbet`} aria-label={t("Sohbetlere dön")}>
              <ArrowLeft />
            </Link>
          </Button>
          {chat.direct && others[0] ? (
            <button
              type="button"
              aria-label={t("{name}: kişi kartı", { name })}
              onClick={() => setPerson(others[0]!.user_id)}
              className="shrink-0 rounded-full"
            >
              <ChatIcon chat={chat} me={me} url={avatar} size={38} />
            </button>
          ) : (
            <ChatIcon chat={chat} me={me} url={avatar} size={38} />
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="flex items-center gap-2 font-heading text-[0.9375rem] font-semibold tracking-[-0.01em]">
              <span className="max-w-[80%] shrink-0 truncate">{name}</span>
              {chat.direct && others[0]?.detail && (
                <span className="min-w-0 truncate text-xs font-normal tracking-normal text-foreground-muted">
                  - {others[0].detail}
                </span>
              )}
              {chat.muted && (
                <BellOff
                  aria-label={t("Sessizde")}
                  className="size-3.5 shrink-0 text-foreground-muted"
                />
              )}
            </h2>
            {(!chat.direct || closed || otherStatus || seen) && (
              <p className="truncate text-xs text-foreground-muted">
                {closed
                  ? t("Panel erişimi yok")
                  : chat.direct
                    ? (otherStatus?.label ?? seen)
                    : chat.about
                      ? chat.about
                      : others.length === 0
                        ? t("Yalnızca siz")
                        : t("Siz, {x}", {
                            x: others.map((m) => m.name ?? UNKNOWN_PERSON).join(", "),
                          })}
              </p>
            )}
          </div>
          {!chat.direct && (
            <AvatarStack
              people={others.map((m) => ({
                id: m.user_id,
                name: m.name ?? UNKNOWN_PERSON,
                src: avatar(m.avatar_path),
              }))}
              className="hidden sm:flex"
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={chat.direct ? t("Sohbet bilgisi") : t("Grup bilgisi")}
            ref={infoButton}
            aria-expanded={info}
            onClick={() => {
              setThread(null);
              setInfo(!info);
            }}
          >
            <Info />
          </Button>
        </header>
      )}
      {!root && <PinBar pins={pins} onJump={(id) => void jump(id)} />}
      {unreadThreads.length > 0 && (
        <button
          type="button"
          onClick={() => openThread(unreadThreads[0]!.root_id)}
          className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-2 text-left text-xs font-medium text-primary hover:bg-surface-muted"
        >
          <MessageSquareMore aria-hidden className="size-3.5" />
          {t("{count} dizide yeni yanıt", { count: unreadThreads.length })}
        </button>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          tabIndex={0}
          role="log"
          aria-label={root ? t("Dizideki mesajlar") : t("Mesajlar")}
          className="flex h-full flex-col [overflow-anchor:none] overflow-y-auto overscroll-contain px-3 py-4 focus-visible:-outline-offset-2 sm:px-5"
        >
          {failed && (
            <Alert title={t("Mesajlar yüklenemedi")}>
              <button type="button" className="underline" onClick={() => void refresh()}>
                {t("Yeniden dene")}
              </button>
            </Alert>
          )}
          {!messages && !failed && (
            <p className="m-auto text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          )}
          {more && (
            <Button size="sm" variant="ghost" className="mx-auto mb-2" onClick={() => void older()}>
              {t("Önceki mesajlar")}
            </Button>
          )}
          {messages?.length === 0 && pending.length === 0 && (
            <p className="m-auto max-w-xs text-center text-sm leading-relaxed text-foreground-muted">
              {t("Henüz mesaj yok. İlk mesajı siz yazın.")}
            </p>
          )}
          {/* Short conversations sit above the writing box. */}
          <div className="mt-auto" />
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at);
            const mine = m.author_id === me;
            const starts =
              newDay ||
              divider?.id === m.id ||
              (!!root && prev?.id === root) ||
              !!prev?.event ||
              prev?.author_id !== m.author_id ||
              micros(m.created_at) - micros(prev.created_at) > BLOCK;
            return (
              <div key={m.id} className="flex flex-col">
                {newDay && (
                  <p className="my-4 text-center text-xs font-medium text-foreground-muted">
                    {dayLabel(m.created_at)}
                  </p>
                )}
                {divider?.id === m.id && (
                  <p className="my-3 flex items-center gap-3 text-xs font-medium text-primary before:h-px before:flex-1 before:bg-primary/30 after:h-px after:flex-1 after:bg-primary/30">
                    {t("Yeni mesajlar")}
                  </p>
                )}
                {m.event ? (
                  <p className="my-2 text-center text-xs text-foreground-muted">
                    {eventText(m, mine)}
                  </p>
                ) : (
                  <MessageRow
                    m={m}
                    mine={mine}
                    starts={starts}
                    onPerson={setPerson}
                    member={chat.members.some((x) => x.user_id === m.author_id)}
                    me={chat.members.find((x) => x.user_id === panel.userId)?.name}
                    onView={(path) =>
                      setViewer({
                        files: (messages ?? []).flatMap((x) => x.files ?? []).filter(viewable),
                        path,
                      })
                    }
                    replies={root ? undefined : threads.find((x) => x.root_id === m.id)}
                    onThread={root ? undefined : () => openThread(m.id)}
                    avatar={avatar(
                      chat.members.find((x) => x.user_id === m.author_id)?.avatar_path,
                    )}
                    fileUrl={fileUrl}
                    highlighted={highlight === m.id}
                    receipt={!root && m.id === lastMine?.id ? receipt(m) : undefined}
                    canWrite={!closed && !readOnly}
                    onReply={() => {
                      setEditing(null);
                      setReplyTo(m);
                    }}
                    onEdit={() => {
                      setReplyTo(null);
                      setEditing(m);
                    }}
                    onDelete={() => setDeleting(m)}
                    mark={marks.find((x) => x.message_id === m.id)}
                    ackPeople={(marks.find((x) => x.message_id === m.id)?.ack_users ?? []).flatMap(
                      (id) => {
                        const x = chat.members.find((y) => y.user_id === id);
                        return x
                          ? [{ id, name: x.name ?? UNKNOWN_PERSON, src: avatar(x.avatar_path) }]
                          : [];
                      },
                    )}
                    onPin={(on) =>
                      void mark(
                        "chat_pin",
                        { p_message_id: m.id, p_on: on },
                        t("Mesaj sabitlenemedi"),
                      )
                    }
                    onSave={(on) =>
                      void mark(
                        "chat_save",
                        { p_message_id: m.id, p_on: on },
                        t("Mesaj kaydedilemedi"),
                      )
                    }
                    onAck={() =>
                      void mark("chat_ack", { p_message_id: m.id }, t("Onay kaydedilemedi"))
                    }
                    onForward={() => setForwarding(m)}
                    reminded={reminders.some((x) => x.message_id === m.id)}
                    onRemind={() => setReminding(m)}
                    onUnread={
                      root || mine
                        ? undefined
                        : () => {
                            // Leaves first: an open conversation would mark itself read again.
                            onLeft();
                            void supabase
                              .rpc("chat_mark_unread", { p_message_id: m.id })
                              .then(({ error }) => {
                                if (error) toast.error(t("Okunmadı olarak işaretlenemedi"));
                                else void reload();
                              });
                          }
                    }
                    onTask={() => setAssigning(m)}
                    poll={polls.find((x) => x.message_id === m.id)}
                    card={cards.find((x) => x.message_id === m.id)}
                    onOpenCard={() => setViewing(m.id)}
                    detail={chat.members.find((x) => x.user_id === m.author_id)?.detail}
                    onVoted={() => void loadMarks()}
                    tasks={tasks.filter((x) => x.message_id === m.id)}
                    onTasksChanged={() => void loadMarks()}
                    reactions={reactions.filter((r) => r.message_id === m.id)}
                    onReact={(reaction) =>
                      void supabase
                        .rpc("chat_react", { p_message_id: m.id, p_reaction: reaction })
                        .then(({ error }) => {
                          if (error) toast.error(t("Tepki verilemedi"));
                          else void loadReactions();
                        })
                    }
                    onJump={(id) => void jump(id)}
                    names={mentionNames}
                  />
                )}
                {root === m.id && <hr className="my-3 border-border" />}
              </div>
            );
          })}
          {pending.map((p, i) => (
            <div key={p.id} className="relative mt-1 flex flex-col items-start pl-11">
              {i === 0 && (messages?.at(-1)?.author_id !== me || !!messages?.at(-1)?.event) && (
                <>
                  <span className="absolute top-2 left-0">
                    <Avatar
                      name={self?.name ?? UNKNOWN_PERSON}
                      id={me}
                      size={32}
                      src={avatar(self?.avatar_path)}
                    />
                  </span>
                  <span className="mt-2 text-sm font-semibold">{self?.name ?? UNKNOWN_PERSON}</span>
                </>
              )}
              <div className="max-w-[75ch] text-sm opacity-70">
                {p.body && <p className="break-words whitespace-pre-wrap">{p.body}</p>}
                {p.files.map((f) => (
                  <p key={f.path} className="truncate">
                    {f.name}
                  </p>
                ))}
              </div>
              {p.failed === null ? (
                <p className="mt-1 text-xs text-foreground-muted">{t("Gönderiliyor…")}</p>
              ) : (
                <p role="alert" className="mt-1 flex gap-3 text-xs text-danger">
                  {p.failed}
                  <button type="button" className="underline" onClick={() => void deliver(p)}>
                    {t("Yeniden gönder")}
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setPending((all) => all.filter((x) => x.id !== p.id))}
                  >
                    {t("Vazgeç")}
                  </button>
                </p>
              )}
            </div>
          ))}
        </div>
        {away && (
          <Button
            variant="secondary"
            size="sm"
            className="absolute right-5 bottom-3 rounded-full shadow-(--shadow-pop)"
            onClick={toBottom}
          >
            <ArrowDown />
            {!root && below > 0 ? t("{count} yeni mesaj", { count: below }) : t("En yeni")}
          </Button>
        )}
      </div>

      {!root && (
        <TypingLine
          text={
            writing.length === 1
              ? t("{name} yazıyor…", { name: writing[0]!.name ?? UNKNOWN_PERSON })
              : writing.length > 1
                ? t("{count} kişi yazıyor…", { count: writing.length })
                : ""
          }
        />
      )}
      {closed || readOnly ? (
        <p className="border-t border-border px-5 py-4 text-sm text-foreground-muted">
          {closed
            ? t(
                "Bu kişinin artık panel erişimi yok. Eski mesajları okuyabilirsiniz, yeni mesaj gönderemezsiniz.",
              )
            : t("Bu grupta yalnızca yöneticiler yazabilir.")}
        </p>
      ) : (
        <>
          {editing && (
            <Composer
              key={editing.id}
              chat={chat}
              root={root}
              replyTo={null}
              editing={editing}
              onCommand={setCommand}
              onCancel={() => setEditing(null)}
              onSend={send}
              onSave={saveEdit}
            />
          )}
          {/* Stays mounted while editing: attached files are not lost. */}
          <div hidden={editing !== null}>
            <Composer
              chat={chat}
              root={root}
              replyTo={replyTo}
              editing={null}
              onCommand={setCommand}
              onCancel={() => setReplyTo(null)}
              onSend={send}
              onSave={saveEdit}
            />
          </div>
        </>
      )}

      <ForwardDialog message={forwarding} onClose={() => setForwarding(null)} />
      {reminding && (
        <RemindDialog
          messageId={reminding.id}
          at={reminders.find((x) => x.message_id === reminding.id)?.remind_at}
          onClose={() => setReminding(null)}
          onDone={() => {
            setReminding(null);
            void loadMarks();
          }}
        />
      )}
      {(command === "request" || command === "document" || command === "announcement") && (
        <ShareDialog
          kind={command}
          conversationId={chat.id}
          thread={root}
          onClose={() => setCommand(null)}
          onDone={() => {
            setCommand(null);
            void refresh();
            void reload();
          }}
        />
      )}
      {viewed && (
        <RecordViewer card={viewed} onClose={closeViewer} onChanged={() => void loadMarks()} />
      )}
      {command === "poll" && (
        <NewPollDialog
          conversationId={chat.id}
          thread={root}
          direct={chat.direct}
          onClose={() => setCommand(null)}
          onDone={() => {
            setCommand(null);
            void refresh();
            void reload();
          }}
        />
      )}
      {command === "task" && (
        <NewTaskDialog
          messageId={null}
          compose={{ conversationId: chat.id, thread: root }}
          people={chat.members.flatMap((x) =>
            x.active && x.name ? [{ id: x.user_id, name: x.name }] : [],
          )}
          onClose={() => setCommand(null)}
          onDone={() => {
            setCommand(null);
            void refresh();
            void reload();
          }}
        />
      )}
      {assigning && (
        <NewTaskDialog
          messageId={assigning.id}
          people={chat.members.flatMap((x) =>
            x.active && x.name ? [{ id: x.user_id, name: x.name }] : [],
          )}
          onClose={() => setAssigning(null)}
          onDone={() => {
            setAssigning(null);
            void loadMarks();
          }}
        />
      )}
      {person && <PersonCard chat={chat} userId={person} onClose={() => setPerson(null)} />}
      {viewer && (
        <FileViewer
          files={viewer.files}
          path={viewer.path}
          onPath={(path) => setViewer(path ? { ...viewer, path } : null)}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("Mesaj silinsin mi?")}
        points={[
          t("Mesaj ve dosyaları sohbetteki herkes için silinir."),
          t('Yerinde "Bu mesaj silindi" yazar.'),
          t("Bu işlem geri alınamaz."),
        ]}
        confirmLabel={t("Mesajı sil")}
        onConfirm={() => deleting && void remove(deleting)}
      />
    </section>
  );
  if (root) return view;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      {view}
      {info && (
        <InfoPanel
          chat={chat}
          pins={pins}
          version={`${messages?.at(-1)?.id}:${messages?.filter((m) => m.deleted).length}`}
          onClose={() => {
            setInfo(false);
            infoButton.current?.focus();
          }}
          onLeft={onLeft}
          onJump={(id, replyOf) => {
            // Over the conversation the panel would hide what it jumps to.
            if (!window.matchMedia("(min-width: 1536px)").matches) setInfo(false);
            if (replyOf) openThread(replyOf, id);
            else void jump(id);
          }}
          onPerson={setPerson}
          onView={(files, path) => setViewer({ files, path })}
        />
      )}
      {thread && (
        <ChatThread
          key={thread.root}
          chat={chat}
          root={thread.root}
          target={thread.target}
          onClose={closeThread}
          onLeft={onLeft}
        />
      )}
    </div>
  );
}

/** What chat_threads_of says about one message of the conversation. */
interface Replies {
  root_id: string;
  replies: number;
  unread: number;
}

interface Reaction {
  message_id: string;
  reaction: "done" | "seen" | "party";
  count: number;
  mine: boolean;
  names: string;
}
const REACTIONS = {
  done: { label: t("Tamam"), icon: Check },
  seen: { label: t("Bakıyorum"), icon: Eye },
  party: { label: t("Tebrikler"), icon: PartyPopper },
};

function MessageRow({
  m,
  mine,
  starts,
  avatar,
  fileUrl,
  highlighted,
  receipt,
  canWrite,
  onReply,
  onEdit,
  onDelete,
  onJump,
  reactions,
  onReact,
  names,
  mark,
  ackPeople,
  onPin,
  onSave,
  onAck,
  onForward,
  replies,
  onThread,
  reminded,
  onRemind,
  onUnread,
  onTask,
  tasks,
  onTasksChanged,
  poll,
  onVoted,
  detail,
  card,
  onOpenCard,
  onPerson,
  onView,
  me,
  member,
}: {
  member: boolean;
  /** My own name, to mark where I am mentioned. */
  me?: string | null;
  onPerson: (userId: string) => void;
  onView: (path: string) => void;
  card?: Card;
  onOpenCard: () => void;
  poll?: Poll;
  onVoted: () => void;
  reminded: boolean;
  onRemind: () => void;
  /** Absent for my own messages and in threads. */
  onUnread?: () => void;
  onTask: () => void;
  tasks: MessageTask[];
  onTasksChanged: () => void;
  replies?: Replies;
  /** Absent inside a thread: a thread has no threads of its own. */
  onThread?: () => void;
  mark?: Mark;
  ackPeople: { id: string; name: string; src?: string }[];
  onPin: (on: boolean) => void;
  onSave: (on: boolean) => void;
  onAck: () => void;
  onForward: () => void;
  /** Whose "@name" is marked. */
  names: string[];
  reactions: Reaction[];
  onReact: (reaction: Reaction["reaction"]) => void;
  m: ChatMessage;
  mine: boolean;
  /** First of a block: carries the name, the photo and more space above. */
  starts: boolean;
  avatar?: string;
  fileUrl: (path: string) => string | undefined;
  highlighted: boolean;
  receipt?: string;
  canWrite: boolean;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onJump: (id: string) => void;
  /** The writer's title and department, shown beside the name in groups. */
  detail?: string | null;
}) {
  const author = m.author_name ?? UNKNOWN_PERSON;
  const toMe =
    !mine && !m.deleted && !!me && !!m.body && mentionParts(m.body, [me]).some((p) => p.mention);
  return (
    <div
      id={`mesaj-${m.id}`}
      className={cn(
        "group -mx-3 flex items-start gap-3 px-3 py-0.5 hover:bg-surface-muted/60 sm:-mx-5 sm:px-5",
        starts && "mt-3",
        toMe && "bg-accent-soft/40",
      )}
    >
      <span className="w-8 shrink-0">
        {starts && (
          <button
            type="button"
            aria-label={t("{name}: kişi kartı", { name: author })}
            // Someone who left the conversation has no card here.
            disabled={!member}
            onClick={() => m.author_id && onPerson(m.author_id)}
            className="block rounded-full"
          >
            <Avatar name={author} id={m.author_id ?? m.id} size={32} src={avatar} />
          </button>
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {starts && (
          <span className="max-w-full truncate text-sm font-semibold">
            {author}
            {detail && (
              <span className="text-xs font-normal text-foreground-muted"> - {detail}</span>
            )}
          </span>
        )}
        <div
          className={cn(
            "flex max-w-[75ch] min-w-0 flex-col items-start gap-1.5 rounded-control text-sm transition-shadow duration-(--duration-panel)",
            highlighted && "ring-2 ring-primary",
          )}
        >
          {!m.deleted && (mark?.forwarded || mark?.important) && (
            <span className="flex gap-3 text-xs font-medium">
              {mark.important && (
                <span className="flex items-center gap-1 text-warning">
                  <TriangleAlert aria-hidden className="size-3.5" />
                  {t("Önemli")}
                </span>
              )}
              {mark.forwarded && (
                <span className="flex items-center gap-1 italic opacity-75">
                  <Forward aria-hidden className="size-3.5" />
                  {t("İletildi")}
                </span>
              )}
            </span>
          )}
          {m.reply && !m.deleted && (
            <button
              type="button"
              onClick={() => onJump(m.reply!.id)}
              className="flex max-w-full min-w-0 flex-col border-l-2 border-primary/60 pl-2.5 text-left text-xs opacity-85 hover:opacity-100"
            >
              <span className="font-medium">{m.reply.author ?? UNKNOWN_PERSON}</span>
              <span className="line-clamp-2 break-words">
                {m.reply.deleted ? t("Bu mesaj silindi") : (m.reply.body ?? t("Dosya"))}
              </span>
            </button>
          )}
          {m.deleted ? (
            <p className="italic opacity-75">{t("Bu mesaj silindi")}</p>
          ) : (
            m.body && (
              <p className="leading-relaxed break-words whitespace-pre-wrap">
                {linkParts(m.body).map((p, i) =>
                  p.href ? (
                    <a
                      key={i}
                      href={p.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all underline underline-offset-2"
                    >
                      {p.text}
                    </a>
                  ) : (
                    mentionParts(p.text, names).map((part, j) =>
                      part.mention ? (
                        <span key={`${i}-${j}`} className="font-semibold text-primary">
                          {part.text}
                        </span>
                      ) : (
                        part.text
                      ),
                    )
                  ),
                )}
              </p>
            )
          )}
          {m.files?.map((f) => (
            <FileItem key={f.path} file={f} url={fileUrl(f.path)} onView={onView} />
          ))}
        </div>
        {mark?.important && !m.deleted && (
          <Ack mark={mark} people={ackPeople} mine={mine} onAck={onAck} />
        )}
        {reactions.length > 0 && !m.deleted && (
          <span className="flex flex-wrap gap-1">
            {reactions.map((r) => {
              const { label, icon: Icon } = REACTIONS[r.reaction];
              return (
                <button
                  key={r.reaction}
                  type="button"
                  aria-pressed={r.mine}
                  aria-label={t("{label}: {count} kişi ({names})", {
                    label,
                    count: r.count,
                    names: r.names,
                  })}
                  title={r.names}
                  onClick={() => onReact(r.reaction)}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
                    r.mine ? "border-primary text-primary" : "border-border text-foreground-muted",
                  )}
                >
                  <Icon aria-hidden className="size-3.5" />
                  {r.count}
                </button>
              );
            })}
          </span>
        )}
        {poll && !m.deleted && <PollBox poll={poll} onDone={onVoted} />}
        {card && !m.deleted && <CardBox card={card} onDone={onVoted} onOpen={onOpenCard} />}
        {tasks.length > 0 && <MessageTasks tasks={tasks} onDone={onTasksChanged} />}
        {replies && (
          <button
            type="button"
            onClick={onThread}
            className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <MessageSquareMore aria-hidden className="size-3.5" />
            {t("{count} yanıt", { count: replies.replies })}
            {replies.unread > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[0.6875rem] text-primary-foreground">
                {t("{count} yeni", { count: replies.unread })}
              </span>
            )}
          </button>
        )}
        <span className="flex gap-1.5 text-[0.6875rem] text-foreground-muted">
          {mark?.pinned && !m.deleted && (
            <Pin role="img" aria-label={t("Sabitlendi")} className="size-3.5 text-primary" />
          )}
          {mark?.saved && !m.deleted && (
            <Bookmark role="img" aria-label={t("Kaydedildi")} className="size-3.5 text-primary" />
          )}
          {reminded && !m.deleted && (
            <CalendarClock
              role="img"
              aria-label={t("Hatırlatma kurulu")}
              className="size-3.5 text-primary"
            />
          )}
          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
          {m.edited_at && <span>{t("· düzenlendi")}</span>}
          {receipt && <span>· {receipt}</span>}
        </span>
      </div>
      {!m.deleted && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("{x}, {x2}: seçenekler", {
                x: mine ? t("Mesajınız") : author,
                x2: clock(m.created_at),
              })}
              className="self-start opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-60"
            >
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <div className="flex">
              {Object.entries(REACTIONS).map(([key, { label, icon: Icon }]) => (
                <DropdownMenuItem
                  key={key}
                  aria-label={label}
                  title={label}
                  className="flex-1 justify-center"
                  onSelect={() => onReact(key as Reaction["reaction"])}
                >
                  <Icon />
                </DropdownMenuItem>
              ))}
            </div>
            {canWrite && (
              <DropdownMenuItem onSelect={onReply}>
                <Reply />
                {t("Yanıtla")}
              </DropdownMenuItem>
            )}
            {m.body && (
              <DropdownMenuItem
                onSelect={() =>
                  void navigator.clipboard.writeText(m.body!).then(
                    () => toast.success(t("Kopyalandı")),
                    () => toast.error(t("Kopyalanamadı")),
                  )
                }
              >
                <Copy />
                {t("Metni kopyala")}
              </DropdownMenuItem>
            )}
            {onThread && (canWrite || replies) && (
              <DropdownMenuItem onSelect={onThread}>
                <MessageSquareMore />
                {t("Yanıt dizisi")}
              </DropdownMenuItem>
            )}
            {canWrite && (
              <DropdownMenuItem onSelect={() => onPin(!mark?.pinned)}>
                <Pin />
                {mark?.pinned ? t("Sabiti kaldır") : t("Sabitle")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => onSave(!mark?.saved)}>
              <Bookmark />
              {mark?.saved ? t("Kaydedilenlerden çıkar") : t("Kaydet")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemind}>
              <CalendarClock />
              {t("Bana hatırlat")}
            </DropdownMenuItem>
            {onUnread && (
              <DropdownMenuItem onSelect={onUnread}>
                <MailOpen />
                {t("Buradan itibaren okunmadı")}
              </DropdownMenuItem>
            )}
            {canWrite && (
              <DropdownMenuItem onSelect={onTask}>
                <CircleCheck />
                {t("Görev oluştur")}
              </DropdownMenuItem>
            )}
            {!poll && !card && (
              <DropdownMenuItem onSelect={onForward}>
                <Forward />
                {t("İlet")}
              </DropdownMenuItem>
            )}
            {mine && m.body && canWrite && !poll && (
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil />
                {t("Düzenle")}
              </DropdownMenuItem>
            )}
            {mine && (
              <DropdownMenuItem tone="danger" onSelect={onDelete}>
                <Trash2 />
                {t("Sil")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function FileItem({
  file,
  url,
  onView,
}: {
  file: ChatFile;
  url?: string;
  onView: (path: string) => void;
}) {
  if (file.mime.startsWith("image/"))
    return (
      <button type="button" aria-label={file.name} onClick={() => onView(file.path)}>
        {/* Fixed box: the list does not move while the picture loads. */}
        <span className="grid h-48 w-64 max-w-full place-items-center overflow-hidden rounded-control bg-surface-muted">
          {url && <img src={url} alt={file.name} className="size-full object-contain" />}
        </span>
      </button>
    );
  return (
    <button
      type="button"
      onClick={() => (viewable(file) ? onView(file.path) : void downloadFile(file))}
      className="flex max-w-full min-w-0 items-center gap-2.5 rounded-control border border-border px-3 py-2 text-left hover:bg-surface-muted"
    >
      <FileText aria-hidden className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{file.name}</span>
        <span className="text-xs text-foreground-muted">
          {fileSize(file.size)} · {viewable(file) ? t("aç") : t("indir")}
        </span>
      </span>
    </button>
  );
}

function Composer({
  chat,
  replyTo,
  editing,
  onCancel,
  onSend,
  onSave,
  root,
  onCommand,
}: {
  onCommand: (name: Exclude<CommandName, "reply">) => void;
  chat: Conversation;
  root?: string;
  replyTo: ChatMessage | null;
  editing: ChatMessage | null;
  onCancel: () => void;
  onSend: (body: string, files: ChatFile[], mentions: string[], important: boolean) => void;
  onSave: (body: string) => Promise<boolean>;
}) {
  const panel = usePanel();
  const draft = root ? `${chat.id}:${root}` : chat.id;
  const [text, setText] = useState(() => editing?.body ?? draftOf(draft) ?? "");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [important, setImportant] = useState(false);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const typedAt = useRef(0);
  // The list of people for "@": where the caret is, the highlighted row, closed with Escape.
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const picked = useRef(new Set<string>());
  const listId = useId();
  const avatar = useSignedUrls(
    "avatars",
    chat.members.map((m) => m.avatar_path),
  );
  const people = chat.members.flatMap((m) =>
    m.user_id !== panel.userId && m.name && m.active
      ? [{ id: m.user_id, name: m.name, detail: m.detail, src: avatar(m.avatar_path) }]
      : [],
  );
  const at = dismissed ? null : mentionAt(text, caret);
  const offers = at
    ? mentionMatches(
        [
          ...people,
          ...(chat.direct ? [] : [{ id: ALL, name: EVERYONE, detail: null, src: undefined }]),
        ],
        at.query,
      )
    : [];
  // "/" as the first character offers commands; anything that matches none is an ordinary message.
  const commands = dismissed || editing ? [] : matchCommands(text, panel.features);
  const [replying, setReplying] = useState(false);
  // "Send later": text of the conversation itself, never with files (they would not be kept).
  const [later, setLater] = useState<{ body: string; mentions: string[] }>();
  const { away } = useChat();
  const other = chat.direct ? chat.members.find((m) => m.user_id !== panel.userId) : undefined;
  const back = other ? away.get(other.user_id) : undefined;
  // A reply's quote would not be kept, so replies are not scheduled.
  const canSchedule =
    !editing && !root && !replyTo && !busy && files.length === 0 && text.trim() !== "";
  const [sendingBack, setSendingBack] = useState(false);
  const listed = commands.length || offers.length;
  const index = Math.min(active, Math.max(0, listed - 1));
  const uploading = files.some((f) => !f.path);
  const canSend = !busy && !uploading && (text.trim() !== "" || (!editing && files.length > 0));

  // Grows with the text up to about eight lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  useEffect(() => {
    if (replyTo || editing || root) box.current?.focus();
  }, [replyTo, editing, root]);

  function change(value: string) {
    setText(value);
    if (editing) return;
    setDraft(draft, value);
    // "Writing…" belongs to the conversation, not to a thread.
    if (!root && value.trim() && Date.now() - typedAt.current > 3000) {
      typedAt.current = Date.now();
      void supabase.rpc("chat_typing", { p_conversation_id: chat.id }).then(() => {});
    }
  }
  async function attach(list: File[]) {
    if (editing || list.length === 0) return;
    const problems = await Promise.all(
      list.map(async (f) => fileProblem(f) ?? (await contentProblem(f, f.name))),
    );
    problems.forEach((problem) => problem && toast.error(problem));
    const good = list.filter((_, i) => !problems[i]);
    const room = MAX_FILES - files.length;
    if (good.length > room)
      toast.error(t("Bir mesaja en çok {MAX_FILES} dosya eklenebilir", { MAX_FILES }));
    await Promise.all(
      good.slice(0, room).map(async (file) => {
        const id = crypto.randomUUID();
        setFiles((all) => [...all, { id, file, path: null }]);
        const ext = extension(file.name);
        const path = `${panel.tenantId}/${chat.id}/${id}.${ext}`;
        const { error } = await supabase.storage
          .from("chat-files")
          .upload(path, file, { contentType: FILE_TYPES[ext] });
        if (error) toast.error(t("{name} yüklenemedi", { name: file.name }));
        setFiles((all) =>
          error
            ? all.filter((f) => f.id !== id)
            : all.map((f) => (f.id === id ? { ...f, path } : f)),
        );
      }),
    );
  }
  function openLater() {
    setLater({
      body: text.trim(),
      mentions: mentionIds(text, people, picked.current, chat.direct ? undefined : EVERYONE),
    });
  }

  async function sendOnReturn() {
    setSendingBack(true);
    const ok = await scheduleMessage(
      {
        conversationId: chat.id,
        id: crypto.randomUUID(),
        body: text.trim(),
        mentions: mentionIds(text, people, picked.current, chat.direct ? undefined : EVERYONE),
        important,
      },
      morningOf(back!),
    );
    setSendingBack(false);
    if (ok) {
      change("");
      setImportant(false);
    }
  }

  async function submit() {
    if (!canSend) return;
    if (editing) {
      setBusy(true);
      if (!(await onSave(text))) setBusy(false);
      return;
    }
    onSend(
      text.trim(),
      files.map(({ file, path }) => ({
        path: path!,
        name: file.name,
        mime: file.type,
        size: file.size,
      })),
      mentionIds(text, people, picked.current, chat.direct ? undefined : EVERYONE),
      important,
    );
    setImportant(false);
    picked.current.clear();
    setFiles([]);
    change("");
    typedAt.current = 0;
    box.current?.focus();
  }
  function mention(offer: Offer) {
    if (!at) return;
    if (offer.id !== ALL) picked.current.add(offer.id);
    const next = `${text.slice(0, at.start)}@${offer.name} ${text.slice(caret)}`;
    const pos = at.start + offer.name.length + 2;
    change(next);
    setCaret(pos);
    setDismissed(true);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(pos, pos);
    });
  }
  function run(name: CommandName) {
    change("");
    if (name === "reply") setReplying(true);
    else onCommand(name);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (commands.length > 0 && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        return setActive((index + step + commands.length) % commands.length);
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        return run(commands[index]!.name);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return setDismissed(true);
      }
    }
    if (offers.length > 0 && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        return setActive((index + step + offers.length) % offers.length);
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        return mention(offers[index]!);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return setDismissed(true);
      }
    }
    if (e.key === "Escape" && (editing || replyTo)) {
      e.preventDefault();
      return onCancel();
    }
    // On a touch keyboard Enter makes a new line; the button sends.
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    void submit();
  }
  function onPaste(e: ClipboardEvent) {
    const pasted = [...e.clipboardData.files];
    if (pasted.length === 0) return;
    e.preventDefault();
    void attach(pasted);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void attach([...e.dataTransfer.files]);
  }

  const about = editing ?? replyTo;
  return (
    <form
      className={cn(
        "relative shrink-0 border-t border-border p-3 sm:px-5",
        dragging && "bg-accent-soft/50",
      )}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {about && (
        <div className="mb-2 flex items-center gap-3 border-l-2 border-primary pl-3 text-xs">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium text-primary">
              {editing
                ? t("Mesajı düzenliyorsunuz")
                : t("Yanıt: {x}", {
                    x:
                      about.author_id === panel.userId
                        ? t("Siz")
                        : (about.author_name ?? UNKNOWN_PERSON),
                  })}
            </span>
            <span className="truncate text-foreground-muted">{about.body ?? t("Dosya")}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("Vazgeç")}
            onClick={onCancel}
          >
            <X />
          </Button>
        </div>
      )}
      {!editing && !root && back && morningOf(back) > new Date() && (
        <p className="mb-2 flex flex-wrap items-center gap-2 rounded-control bg-surface-muted px-3 py-2 text-xs">
          <CalendarClock aria-hidden className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            {t("{name} izinde, dönüş {date}.", {
              name: other?.name ?? UNKNOWN_PERSON,
              date: morningOf(back).toLocaleDateString(dateLocale(), {
                day: "numeric",
                month: "long",
              }),
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canSchedule || sendingBack}
            onClick={() => void sendOnReturn()}
          >
            {t("Döndüğünde gönder")}
          </Button>
        </p>
      )}
      {files.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label={t("Eklenen dosyalar")}>
          {files.map((f) => (
            <li
              key={f.id}
              className="flex max-w-60 items-center gap-2 rounded-control border border-border bg-surface py-1 pr-1 pl-3 text-xs"
            >
              <span className="truncate">{f.file.name}</span>
              <span className="shrink-0 text-foreground-muted">
                {f.path ? fileSize(f.file.size) : t("Yükleniyor…")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("{name}: kaldır", { name: f.file.name })}
                onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-1.5 rounded-card bg-background p-1.5 shadow-(--shadow-control) ring-1 ring-border-input ring-inset focus-within:ring-2 focus-within:ring-primary/70">
        {!editing && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("Dosya ekle")}
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              accept={Object.keys(FILE_TYPES)
                .map((e) => `.${e}`)
                .join(",")}
              onChange={(e) => {
                void attach([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </>
        )}
        {!editing && !root && (
          <Button
            type="button"
            variant={important ? "secondary" : "ghost"}
            size="icon"
            aria-pressed={important}
            aria-label={t("Önemli: okuyanlardan onay iste")}
            title={t("Önemli: okuyanlardan onay iste")}
            className={important ? "text-warning" : undefined}
            onClick={() => setImportant(!important)}
          >
            <TriangleAlert />
          </Button>
        )}
        {!editing && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Komutlar")}
            title={t("Komutlar")}
            // Phones have no room for it; typing "/" does the same.
            className="max-sm:hidden"
            disabled={text !== "" && text !== "/"}
            onClick={() => {
              setDismissed(false);
              setActive(0);
              change(text === "/" ? "" : "/");
              box.current?.focus();
            }}
          >
            <span aria-hidden className="font-heading text-lg leading-none">
              /
            </span>
          </Button>
        )}
        <textarea
          ref={box}
          rows={1}
          value={text}
          maxLength={4000}
          aria-label={root ? t("Diziye yanıt") : t("Mesaj")}
          placeholder={
            dragging
              ? t("Dosyayı bırakın")
              : root
                ? t("Diziye yanıt yazın")
                : t("Mesaj yazın, @ ile bahsedin")
          }
          aria-autocomplete="list"
          aria-controls={listed > 0 ? listId : undefined}
          aria-activedescendant={listed > 0 ? `${listId}-${index}` : undefined}
          onChange={(e) => {
            change(e.target.value);
            setCaret(e.target.selectionStart);
            setDismissed(false);
            setActive(0);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          className="max-h-[12.5rem] min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-sm leading-5 outline-none placeholder:truncate placeholder:text-foreground-muted/70 pointer-coarse:text-base"
        />
        {!editing && !root && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Sonra gönder")}
            title={t("Sonra gönder")}
            // Phones show it once there is something to send.
            className={text.trim() === "" ? "max-sm:hidden" : undefined}
            disabled={!canSchedule}
            onClick={openLater}
          >
            <CalendarClock />
          </Button>
        )}
        <Button
          type="submit"
          size="icon"
          disabled={!canSend}
          aria-label={editing ? t("Kaydet") : t("Gönder")}
        >
          <SendHorizontal />
        </Button>
      </div>
      {commands.length > 0 && (
        <CommandList id={listId} commands={commands} active={index} onPick={run} />
      )}
      {later && (
        <ScheduleDialog
          conversationId={chat.id}
          body={later.body}
          mentions={later.mentions}
          important={important}
          back={back}
          onClose={() => setLater(undefined)}
          onDone={() => {
            setLater(undefined);
            change("");
            setImportant(false);
          }}
        />
      )}
      {replying && (
        <QuickReplies
          onClose={() => setReplying(false)}
          onPick={(body) => {
            change(body);
            setReplying(false);
            // After the dialog has given the focus back.
            setTimeout(() => box.current?.focus(), 50);
          }}
        />
      )}
      {offers.length > 0 && (
        <MentionList
          id={listId}
          offers={offers}
          index={index}
          onHover={setActive}
          onPick={mention}
        />
      )}
    </form>
  );
}
