"use client";
import { t } from "./i18n";

import {
  FILE_TYPES,
  MAX_FILES,
  type MessageFile,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUS,
  SUPPORT_TEAM,
  type SupportMessage,
  type SupportTemplate,
  type SupportTicket,
  clock,
  dayLabel,
  extension,
  fileProblem,
  fileSize,
  linkParts,
  listTime,
  mergeLatest,
  micros,
  slashQuery,
  supportEventText,
  supportText,
  contentProblem,
} from "@motivera/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowDown,
  FileText,
  LockKeyhole,
  MessageSquareText,
  Paperclip,
  SendHorizontal,
  X,
} from "./icons";
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Avatar, Badge, type BadgeTone } from "./components/badge";
import { Button } from "./components/button";
import { Alert } from "./components/field";
import { toast } from "./components/toast";
import { TypingLine } from "./components/typing";
import { cn } from "./lib";

// Support tickets for both apps: the panel acts for a firm, HQ for the Motivera team.

const PAGE = 50;
const MAX_PAGE = 200;
/** Messages of one person within five minutes read as one block. */
const BLOCK = 5 * 60 * 1e6;
const BUCKET = "support-files";
const KEYS = ["Enter", "Tab", "Escape"]; // i18n-stored: key names
const UNKNOWN = t("Eski kullanıcı");

/** Broadcast from the database: ids only. "resync" is local, after a (re)connect. */
export interface SupportEvent {
  type: "message" | "read" | "typing" | "change" | "resync";
  ticket?: string;
  /** Which side acted. */
  hq?: boolean;
  /** Left out in the panel when the team acted. */
  user?: string;
}

export interface SupportState {
  client: SupabaseClient;
  /** The Motivera side. */
  hq: boolean;
  userId: string;
  /** undefined until loaded. */
  tickets?: SupportTicket[];
  failed: boolean;
  reload: () => Promise<void>;
  listen: (fn: (e: SupportEvent) => void) => () => void;
}

/**
 * Tickets and their one realtime channel, for every page of an app.
 * tenantId null: the Motivera team, every firm. onMessage: the other side wrote.
 */
export function useSupport({
  client,
  tenantId,
  userId,
  enabled = true,
  onMessage,
}: {
  client: SupabaseClient;
  tenantId: string | null;
  userId: string;
  enabled?: boolean;
  onMessage: (ticket: SupportTicket) => void;
}): SupportState {
  const hq = tenantId === null;
  const [tickets, setTickets] = useState<SupportTicket[]>();
  const [failed, setFailed] = useState(false);
  const listeners = useRef(new Set<(e: SupportEvent) => void>());
  const announce = useRef(new Set<string>());
  const tell = useRef(onMessage);
  tell.current = onMessage;

  const reload = useCallback(async () => {
    if (!enabled) return;
    const { data, error } = await client.rpc("support_list", { p_tenant_id: tenantId });
    // Silent on other pages; the support page says it.
    setFailed(!!error);
    if (error) return;
    const list = data as SupportTicket[];
    setTickets(list);
    for (const id of announce.current) {
      const found = list.find((x) => x.id === id);
      if (found && found.unread > 0) tell.current(found);
    }
    announce.current.clear();
  }, [client, tenantId, enabled]);
  useEffect(() => void reload(), [reload]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const emit = (e: SupportEvent) => listeners.current.forEach((fn) => fn(e));
    // A burst of events asks for the list once.
    const soon = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void reload();
      }, 250);
    };
    const resync = () => {
      emit({ type: "resync" });
      soon();
    };
    const visible = () => document.visibilityState === "visible" && resync();
    let live = true;
    const channel = client.channel(hq ? "hq:support" : `tenant:${tenantId}:support:${userId}`, {
      config: { private: true },
    });
    void client.realtime.setAuth().then(() => {
      if (!live) return;
      channel
        .on("broadcast", { event: "support" }, ({ payload }) => {
          const e = payload as SupportEvent;
          emit(e);
          if (e.type === "typing") return;
          if (e.type === "message" && e.hq !== hq && e.ticket) announce.current.add(e.ticket);
          soon();
        })
        // Broadcasts sent while the connection was down are lost.
        .subscribe((status) => status === "SUBSCRIBED" && resync());
    });
    document.addEventListener("visibilitychange", visible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", visible);
      clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [client, hq, tenantId, userId, enabled, reload]);

  const listen = useCallback((fn: (e: SupportEvent) => void) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);
  return useMemo(
    () => ({ client, hq, userId, tickets, failed, reload, listen }),
    [client, hq, userId, tickets, failed, reload, listen],
  );
}

/** Set by each app around its signed-in pages. */
export const SupportContext = createContext<SupportState | null>(null);
export function useSupportState() {
  const support = useContext(SupportContext);
  if (!support) throw new Error("useSupportState outside SupportContext");
  return support;
}

/** The database's own sentence for a mistake of the person, otherwise the given one. */
export const supportError = (error: { code?: string; message: string }, fallback: string) =>
  error.code === "22023" ? error.message : fallback;

const STATUS_TONE: Record<SupportTicket["status"], { firm: BadgeTone; hq: BadgeTone }> = {
  open: { firm: "neutral", hq: "warning" },
  waiting: { firm: "accent", hq: "neutral" },
  resolved: { firm: "success", hq: "success" },
  closed: { firm: "neutral", hq: "neutral" },
};
export function SupportStatusBadge({
  status,
  hq,
}: {
  status: SupportTicket["status"];
  hq: boolean;
}) {
  const side = hq ? "hq" : "firm";
  return (
    <Badge tone={STATUS_TONE[status][side]} dot>
      {t(SUPPORT_STATUS[status][side])}
    </Badge>
  );
}

/** Ticket rows; link is the app's router link. */
export function SupportList({
  tickets,
  openId,
  hq,
  link,
}: {
  tickets: SupportTicket[];
  openId?: string;
  hq: boolean;
  link: (p: { id: string; className: string; current: boolean; children: ReactNode }) => ReactNode;
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {tickets.map((row) => {
        const unread = row.unread > 0;
        const last = row.last;
        const text =
          last?.body ??
          (last && last.files > 1 ? t("{count} dosya", { count: last.files }) : t("Dosya"));
        return (
          <li key={row.id}>
            {link({
              id: row.id,
              current: row.id === openId,
              className: cn(
                "flex flex-col gap-1 rounded-[12px] px-3 py-2.5 transition-colors duration-(--duration-micro)",
                row.id === openId ? "bg-accent-soft" : "hover:bg-surface-muted",
              ),
              children: (
                <>
                  <span className="flex items-baseline justify-between gap-2 text-[0.6875rem] text-foreground-muted">
                    <span className="truncate">
                      {hq
                        ? row.tenant_name
                        : `#${row.number} · ${t(SUPPORT_CATEGORIES[row.category])}`}
                    </span>
                    <span className="shrink-0">{listTime(row.last_message_at)}</span>
                  </span>
                  <span
                    className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}
                  >
                    {row.subject}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "truncate text-xs",
                        unread ? "text-foreground" : "text-foreground-muted",
                      )}
                    >
                      {last && last.hq === hq
                        ? hq
                          ? t("Ekip: ")
                          : row.mine
                            ? t("Siz: ")
                            : t("Ekibiniz: ")
                        : ""}
                      {text}
                    </span>
                    {unread && (
                      <span className="grid h-[1.125rem] min-w-[1.125rem] shrink-0 place-items-center rounded-full bg-primary px-1 text-[0.6875rem] font-semibold text-on-primary tabular-nums">
                        {row.unread > 99 ? "99+" : row.unread}
                        <span className="sr-only"> {t("okunmamış mesaj")}</span>
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <SupportStatusBadge status={row.status} hq={hq} />
                    {(row.priority === "urgent" || row.priority === "high") && (
                      <Badge tone={row.priority === "urgent" ? "danger" : "warning"}>
                        {t(SUPPORT_PRIORITIES[row.priority])}
                      </Badge>
                    )}
                    {hq && (
                      <span className="truncate text-xs text-foreground-muted">
                        {row.assignee_name ?? t("Atanmamış")}
                      </span>
                    )}
                    {!hq && !row.mine && (
                      <span className="truncate text-xs text-foreground-muted">
                        {row.opener_name ?? UNKNOWN}
                      </span>
                    )}
                  </span>
                </>
              ),
            })}
          </li>
        );
      })}
    </ul>
  );
}

/** Puts one file into the ticket's folder; null when it did not work. */
export async function uploadSupportFile(
  client: SupabaseClient,
  ticket: { id: string; tenant_id: string },
  file: File,
): Promise<MessageFile | null> {
  const problem = await contentProblem(file, file.name);
  if (problem) {
    toast.error(problem);
    return null;
  }
  const ext = extension(file.name);
  const path = `${ticket.tenant_id}/${ticket.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, file, { contentType: FILE_TYPES[ext] });
  return error ? null : { path, name: file.name, mime: FILE_TYPES[ext]!, size: file.size };
}

/** Sent from this tab and not confirmed yet. */
interface Pending {
  id: string;
  body: string;
  files: MessageFile[];
  internal: boolean;
  failed: string | null;
}

/** Text written but not sent, by ticket, while the app stays open. A note stays a note. */
const drafts = new Map<string, { text: string; internal: boolean }>();

/** The conversation of one ticket. Mount with key={ticket.id}. */
export function SupportThread({
  support,
  ticket,
  templates,
  readOnly,
  children,
}: {
  support: SupportState;
  ticket: SupportTicket;
  /** The team's texts for "/"; left out in the panel. */
  templates?: SupportTemplate[];
  /** Why the person cannot write here, instead of the writing box. */
  readOnly?: ReactNode;
  /** Between the messages and the writing box, for example the rating. */
  children?: ReactNode;
}) {
  const { client, hq, listen, reload } = support;
  const [messages, setMessages] = useState<SupportMessage[]>();
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [typingAt, setTypingAt] = useState(0);
  const [away, setAway] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const heightBefore = useRef<number | null>(null);
  const loaded = useRef<SupportMessage[]>([]);
  const loadingOlder = useRef(false);
  const marked = useRef<string | null>(null);
  const asked = useRef(0);

  const show = useCallback((list: SupportMessage[]) => {
    loaded.current = list;
    setMessages(list);
    setPending((p) => p.filter((x) => !list.some((m) => m.id === x.id)));
  }, []);
  const fetchPage = useCallback(
    async (limit: number, before: string | null) => {
      const { data, error } = await client.rpc("support_messages_of", {
        p_ticket_id: ticket.id,
        p_hq: hq,
        p_before: before,
        p_limit: limit,
      });
      return error ? null : (data as SupportMessage[]);
    },
    [client, hq, ticket.id],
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
    if (loaded.current.length === 0) setMore(page.length === limit);
    const next = mergeLatest(loaded.current, page, limit);
    if (next.length < loaded.current.length) setMore(true);
    show(next);
  }, [fetchPage, show]);
  const older = useCallback(async () => {
    const first = loaded.current[0];
    if (!first || loadingOlder.current) return;
    loadingOlder.current = true;
    const page = await fetchPage(PAGE, first.created_at);
    loadingOlder.current = false;
    if (!page) return;
    heightBefore.current = scroller.current?.scrollHeight ?? null;
    setMore(page.length === PAGE);
    show([...page.reverse(), ...loaded.current]);
  }, [fetchPage, show]);

  useEffect(() => void refresh(), [refresh]);
  useEffect(
    () =>
      listen((e) => {
        if (e.type === "resync") return void refresh();
        if (e.ticket !== ticket.id) return;
        if (e.type === "message" || e.type === "change") void refresh();
        if (e.type === "typing" && e.hq !== hq) setTypingAt(Date.now());
        if (e.type === "message" && e.hq !== hq) setTypingAt(0);
      }),
    [listen, refresh, ticket.id, hq],
  );
  // The typing sign goes away on its own.
  useEffect(() => {
    if (!typingAt) return;
    const timer = setTimeout(() => setTypingAt(0), 4500);
    return () => clearTimeout(timer);
  }, [typingAt]);

  const images = (messages ?? [])
    .flatMap((m) => m.files ?? [])
    .filter((f) => f.mime.startsWith("image/") && !urls[f.path])
    .map((f) => f.path)
    .join("|");
  useEffect(() => {
    if (!images) return;
    let live = true;
    void client.storage
      .from(BUCKET)
      .createSignedUrls(images.split("|"), 3600)
      .then(({ data }) => {
        const got = (data ?? []).filter((d) => d.path && d.signedUrl);
        if (live && got.length > 0)
          setUrls((u) => ({ ...u, ...Object.fromEntries(got.map((d) => [d.path, d.signedUrl])) }));
      });
    return () => {
      live = false;
    };
  }, [client, images]);

  // Stay at the newest message; keep the place when older ones are put on top.
  // The browser's own scroll anchoring is off: it would move the list a second time (Safari has none).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (heightBefore.current !== null) {
      el.scrollTop += el.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, pending]);

  // Read once the newest message is really on screen.
  const newest = messages?.at(-1)?.id;
  const markRead = useCallback(async () => {
    const last = loaded.current.at(-1);
    if (!last || !atBottom.current || document.visibilityState !== "visible") return;
    if (marked.current === last.id) return;
    marked.current = last.id;
    const { error } = await client.rpc("support_mark_read", {
      p_ticket_id: ticket.id,
      p_hq: hq,
      p_at: last.created_at,
    });
    if (error) marked.current = null;
  }, [client, hq, ticket.id]);
  useEffect(() => void markRead(), [markRead, newest]);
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

  async function deliver(p: Pending) {
    setPending((all) => [...all.filter((x) => x.id !== p.id), { ...p, failed: null }]);
    const { error } = await client.rpc("support_send", {
      p_ticket_id: ticket.id,
      p_hq: hq,
      p_id: p.id,
      p_body: p.body,
      p_internal: p.internal,
      p_files: p.files.map((f) => ({ path: f.path, name: f.name })),
    });
    if (error)
      return setPending((all) =>
        all.map((x) =>
          x.id === p.id ? { ...x, failed: supportError(error, t("Gönderilemedi")) } : x,
        ),
      );
    await refresh();
    void reload();
  }
  async function download(file: MessageFile) {
    const { data, error } = await client.storage
      .from(BUCKET)
      .createSignedUrl(file.path, 60, { download: file.name });
    if (error) return toast.error(t("Dosya açılamadı"));
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.click();
  }

  const lastMine = messages?.findLast((m) => m.mine && !m.event && !m.internal);
  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          tabIndex={0}
          role="log"
          aria-label={t("Mesajlar")}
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
          <div className="mt-auto" />
          {messages?.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at);
            const starts =
              newDay ||
              isLine(prev) ||
              prev.hq !== m.hq ||
              prev.author_name !== m.author_name ||
              prev.internal !== m.internal ||
              micros(m.created_at) - micros(prev.created_at) > BLOCK;
            return (
              <div key={m.id} className="flex flex-col">
                {newDay && (
                  <p className="my-4 text-center text-xs font-medium text-foreground-muted">
                    {dayLabel(m.created_at)}
                  </p>
                )}
                {isLine(m) ? (
                  <p className="my-2 text-center text-xs text-foreground-muted">
                    {supportEventText(m)} · {clock(m.created_at)}
                  </p>
                ) : (
                  <Row
                    m={m}
                    own={m.hq === hq}
                    starts={starts}
                    urls={urls}
                    onDownload={(f) => void download(f)}
                    receipt={
                      m.event === "auto"
                        ? t("Otomatik mesaj")
                        : m.id === lastMine?.id
                          ? ticket.read_at && micros(ticket.read_at) >= micros(m.created_at)
                            ? t("Okundu")
                            : t("Gönderildi")
                          : undefined
                    }
                  />
                )}
              </div>
            );
          })}
          {pending.map((p) => (
            <div key={p.id} className="mt-1 flex flex-col items-end">
              <div
                className={cn(
                  "max-w-[min(36rem,85%)] rounded-card px-3.5 py-2 text-sm opacity-70",
                  p.internal ? internalBubble : "bg-accent-soft text-on-accent-soft",
                )}
              >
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
            onClick={() => {
              atBottom.current = true;
              scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
            }}
          >
            <ArrowDown />
            {ticket.unread > 0 ? t("{count} yeni mesaj", { count: ticket.unread }) : t("En yeni")}
          </Button>
        )}
      </div>
      <TypingLine
        text={
          typingAt ? t("{name} yazıyor…", { name: hq ? ticket.tenant_name : SUPPORT_TEAM }) : ""
        }
      />
      {children}
      {readOnly ? (
        <p className="border-t border-border px-5 py-4 text-sm text-foreground-muted">{readOnly}</p>
      ) : (
        <Composer
          support={support}
          ticket={ticket}
          templates={templates}
          onSend={(body, files, internal) => {
            atBottom.current = true;
            void deliver({ id: crypto.randomUUID(), body, files, internal, failed: null });
          }}
        />
      )}
    </>
  );
}

/** A line about the ticket; an automatic message is shown as a message. */
const isLine = (m: SupportMessage) => m.event !== null && m.event !== "auto";

const internalBubble = "border border-dashed border-warning/50 bg-warning/[0.08] text-foreground";

function Row({
  m,
  own,
  starts,
  urls,
  receipt,
  onDownload,
}: {
  m: SupportMessage;
  /** Written by the side the person is on. */
  own: boolean;
  /** First of a block: carries the name and more space above. */
  starts: boolean;
  urls: Record<string, string>;
  receipt?: string;
  onDownload: (f: MessageFile) => void;
}) {
  const author = m.author_name ?? (m.hq ? SUPPORT_TEAM : UNKNOWN);
  return (
    <div
      className={cn(
        "flex items-end gap-2",
        own ? "flex-row-reverse" : "flex-row",
        starts ? "mt-3" : "mt-1",
      )}
    >
      {!own && (
        <span className="w-8 shrink-0 self-start">
          {starts && <Avatar name={author} id={author} size={32} />}
        </span>
      )}
      <div
        className={cn(
          "flex max-w-[min(36rem,82%)] min-w-0 flex-col gap-1",
          own ? "items-end" : "items-start",
        )}
      >
        {starts && !m.mine && (
          <span className="text-xs font-medium text-foreground-muted">{author}</span>
        )}
        <div
          className={cn(
            "flex max-w-full min-w-0 flex-col gap-1.5 rounded-card px-3.5 py-2 text-sm",
            m.internal
              ? internalBubble
              : own
                ? "bg-accent-soft text-on-accent-soft"
                : "bg-surface-muted text-foreground",
          )}
        >
          {m.internal && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
              <LockKeyhole aria-hidden className="size-3.5" />
              {t("İç not, firma görmez")}
            </p>
          )}
          {m.body && (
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
                  p.text
                ),
              )}
            </p>
          )}
          {m.files?.map((f) =>
            f.mime.startsWith("image/") ? (
              <a
                key={f.path}
                href={urls[f.path]}
                target="_blank"
                rel="noopener noreferrer"
                className="grid h-48 w-64 max-w-full place-items-center overflow-hidden rounded-control bg-background/60"
              >
                {urls[f.path] && (
                  <img src={urls[f.path]} alt={f.name} className="size-full object-contain" />
                )}
              </a>
            ) : (
              <button
                key={f.path}
                type="button"
                onClick={() => onDownload(f)}
                className="flex max-w-full min-w-0 items-center gap-2.5 rounded-control bg-background/60 px-3 py-2 text-left hover:bg-background"
              >
                <FileText aria-hidden className="size-5 shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{f.name}</span>
                  <span className="text-xs opacity-75">
                    {fileSize(f.size)} · {t("indir")}
                  </span>
                </span>
              </button>
            ),
          )}
        </div>
        <span className="flex gap-1.5 text-[0.6875rem] text-foreground-muted">
          <time dateTime={m.created_at}>{clock(m.created_at)}</time>
          {receipt && <span>· {receipt}</span>}
        </span>
      </div>
    </div>
  );
}

function Composer({
  support,
  ticket,
  templates,
  onSend,
}: {
  support: SupportState;
  ticket: SupportTicket;
  templates?: SupportTemplate[];
  onSend: (body: string, files: MessageFile[], internal: boolean) => void;
}) {
  const { client, hq } = support;
  // A closed ticket only takes notes of the team.
  const closed = ticket.status === "closed";
  const [internal, setInternal] = useState(() => drafts.get(ticket.id)?.internal ?? false);
  // Stays a note when the ticket is opened again, so a half-written one never becomes an answer.
  if (hq && closed && !internal) setInternal(true);
  const [text, setText] = useState(() => drafts.get(ticket.id)?.text ?? "");
  const [files, setFiles] = useState<{ id: string; file: File; done: MessageFile | null }[]>([]);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const typedAt = useRef(0);
  const [slash, setSlash] = useState<{ at: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const menuId = useId();
  const low = (s: string) => s.toLocaleLowerCase("tr-TR");
  const found =
    slash && templates ? templates.filter((x) => low(x.title).includes(low(slash.query))) : [];
  const picked = found[Math.min(active, found.length - 1)];
  // What is typed after "/" decides; the arrow keys then move in the list.
  function look() {
    const el = box.current;
    if (!el || !templates) return;
    const next =
      el.selectionStart === el.selectionEnd
        ? slashQuery(el.value.slice(0, el.selectionStart))
        : null;
    if (next?.at === slash?.at && next?.query === slash?.query) return;
    setSlash(next);
    setActive(0);
  }
  /** Puts the text in place of from..caret; the caret goes behind it. */
  function put(value: string, from: number) {
    const el = box.current!;
    const end = from + value.length;
    change(el.value.slice(0, from) + value + el.value.slice(el.selectionEnd));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(end, end);
      look();
    });
  }
  function choose(tpl: SupportTemplate) {
    put(supportText(tpl.body, ticket), slash!.at);
    setSlash(null);
  }
  const canSend = files.every((f) => f.done) && (text.trim() !== "" || files.length > 0);

  // Grows with the text up to about eight lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  function change(value: string) {
    setText(value);
    if (value) drafts.set(ticket.id, { text: value, internal });
    else drafts.delete(ticket.id);
    // The firm does not hear that a note is being written.
    if (!internal && value.trim() && Date.now() - typedAt.current > 3000) {
      typedAt.current = Date.now();
      void client.rpc("support_typing", { p_ticket_id: ticket.id, p_hq: hq }).then(() => {});
    }
  }
  async function attach(list: File[]) {
    const good = list.filter((f) => {
      const problem = fileProblem(f);
      if (problem) toast.error(problem);
      return !problem;
    });
    const room = MAX_FILES - files.length;
    if (good.length > room)
      toast.error(t("Bir mesaja en çok {n} dosya eklenebilir", { n: MAX_FILES }));
    await Promise.all(
      good.slice(0, room).map(async (file) => {
        const id = crypto.randomUUID();
        setFiles((all) => [...all, { id, file, done: null }]);
        const done = await uploadSupportFile(client, ticket, file);
        if (!done) toast.error(t("{name} yüklenemedi", { name: file.name }));
        setFiles((all) =>
          done
            ? all.map((f) => (f.id === id ? { ...f, done } : f))
            : all.filter((f) => f.id !== id),
        );
      }),
    );
  }
  function submit() {
    if (!canSend) return;
    onSend(
      text.trim(),
      files.map((f) => f.done!),
      internal,
    );
    setFiles([]);
    change("");
    typedAt.current = 0;
    box.current?.focus();
  }
  function onKeyDown(e: KeyboardEvent) {
    if (picked && !e.nativeEvent.isComposing) {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step) setActive((found.indexOf(picked) + step + found.length) % found.length);
      else if (!e.shiftKey && (e.key === "Enter" || e.key === "Tab")) choose(picked);
      else if (e.key === "Escape") setSlash(null);
      if (step || KEYS.includes(e.key)) {
        if (!e.shiftKey) e.preventDefault();
        return;
      }
    }
    // On a touch keyboard Enter makes a new line; the button sends.
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    submit();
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

  return (
    <form
      className={cn(
        "relative shrink-0 border-t border-border p-3 sm:px-5",
        dragging && "bg-accent-soft/50",
      )}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {picked && (
        <ul
          id={menuId}
          role="listbox"
          aria-label={t("Şablon yanıtlar")}
          className="absolute inset-x-3 bottom-full z-10 mb-2 max-h-72 overflow-y-auto rounded-card border border-border bg-background p-1.5 shadow-(--shadow-pop) sm:inset-x-5"
        >
          {found.map((tpl) => (
            <li
              key={tpl.id}
              id={`${menuId}-${tpl.id}`}
              role="option"
              aria-selected={tpl === picked}
              ref={tpl === picked ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              // The writing box keeps the focus.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(found.indexOf(tpl))}
              onClick={() => choose(tpl)}
              className={cn(
                "flex cursor-pointer flex-col gap-0.5 rounded-control px-3 py-2",
                tpl === picked && "bg-accent-soft text-on-accent-soft",
              )}
            >
              <span className="truncate text-sm font-medium">{tpl.title}</span>
              <span className="truncate text-xs opacity-80">{supportText(tpl.body, ticket)}</span>
            </li>
          ))}
        </ul>
      )}
      {hq && (
        <div role="group" aria-label={t("Kime yazıyorsunuz")} className="mb-2 flex gap-1">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={internal === v}
              disabled={closed && !v}
              onClick={() => {
                setInternal(v);
                if (text) drafts.set(ticket.id, { text, internal: v });
              }}
              className={cn(
                "h-8 rounded-full px-3 text-xs font-medium transition-colors duration-(--duration-micro) disabled:opacity-40",
                internal !== v
                  ? "text-foreground-muted hover:bg-surface-muted"
                  : v
                    ? "bg-warning/[0.12] text-warning"
                    : "bg-accent-soft text-on-accent-soft",
              )}
            >
              {v ? t("İç not") : t("Firmaya yanıt")}
            </button>
          ))}
        </div>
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
                {f.done ? fileSize(f.file.size) : t("Yükleniyor…")}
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
      <div
        className={cn(
          "flex items-end gap-1.5 rounded-card bg-background p-1.5 shadow-(--shadow-control) ring-1 ring-border-input ring-inset focus-within:ring-2 focus-within:ring-primary/70",
          internal && "bg-warning/[0.06] ring-warning/40 focus-within:ring-warning/60",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("Dosya ekle")}
          onClick={() => picker.current?.click()}
        >
          <Paperclip />
        </Button>
        {templates && templates.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Şablon yanıt seç")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (slash) return setSlash(null);
              const at = box.current!.selectionStart;
              put(at === 0 || /\s/.test(text[at - 1]!) ? "/" : " /", at);
            }}
          >
            <MessageSquareText />
          </Button>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={SUPPORT_FILE_ACCEPT}
          onChange={(e) => {
            void attach([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <textarea
          ref={box}
          rows={1}
          value={text}
          maxLength={4000}
          aria-label={internal ? t("İç not") : t("Mesaj")}
          placeholder={
            dragging
              ? t("Dosyayı bırakın")
              : internal
                ? t("Yalnızca ekip görür")
                : templates?.length
                  ? t("Mesaj yazın, şablon için /")
                  : t("Mesaj yazın")
          }
          aria-autocomplete={templates && "list"}
          aria-controls={picked && menuId}
          aria-activedescendant={picked && `${menuId}-${picked.id}`}
          onChange={(e) => {
            change(e.target.value);
            look();
          }}
          onSelect={look}
          onBlur={() => setSlash(null)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          className="max-h-[12.5rem] min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-sm leading-5 outline-none placeholder:text-foreground-muted/70 pointer-coarse:text-base"
        />
        <Button type="submit" size="icon" disabled={!canSend} aria-label={t("Gönder")}>
          <SendHorizontal />
        </Button>
      </div>
    </form>
  );
}

export const SUPPORT_FILE_ACCEPT = Object.keys(FILE_TYPES)
  .map((e) => `.${e}`)
  .join(",");
