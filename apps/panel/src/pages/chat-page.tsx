import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
} from "@motivera/ui";
import {
  AtSign,
  Bookmark,
  CalendarClock,
  Paperclip,
  Pin,
  type LucideIcon,
  MailOpen,
  MessagesSquare,
  SquarePen,
  UsersRound,
} from "lucide-react";
import { BellOff } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { type Conversation, conversationName, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { matches } from "./audience";
import { NewChatDialog, ChatSettings } from "./chat-dialogs";
import { UNKNOWN_PERSON, listTime, previewText } from "./chat-format";
import { SAVED_CHANGED } from "./chat-marks";
import { SoundSettings } from "./chat-notify";
import { useDrafts } from "./chat-drafts";
import { ScheduledList } from "./chat-later";
import { ChatIcon, ChatThread } from "./chat-thread";

const FILTERS = ["all", "unread", "mentions", "saved", "scheduled", "groups"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<Filter, [LucideIcon, string]> = {
  all: [MessagesSquare, t("Tümü")],
  unread: [MailOpen, t("Okunmayanlar")],
  mentions: [AtSign, t("Bahsetmeler")],
  saved: [Bookmark, t("Kaydettiklerim")],
  scheduled: [CalendarClock, t("Zamanlanmış")],
  groups: [UsersRound, t("Gruplar")],
};
/** Days back a search can be narrowed to; "0" is any time. */
const SINCE: [string, string][] = [
  ["0", t("Her zaman")],
  ["7", t("Son 7 gün")],
  ["30", t("Son 30 gün")],
  ["365", t("Son 1 yıl")],
];
const EMPTY: Record<Exclude<Filter, "all" | "scheduled">, string> = {
  unread: t("Okunmamış mesajınız yok."),
  mentions: t("Sizden henüz bahsedilmedi."),
  saved: t("Kaydettiğiniz mesaj yok."),
  groups: t("Henüz bir grupta değilsiniz."),
};

interface Hit {
  id: string;
  conversation_id: string;
  author_name: string | null;
  body: string | null;
  created_at: string;
}

/** /:slug/sohbet/:conversationId? — conversations on the left, the open one on the right; one at a time on a phone. */
export function ChatPage() {
  const panel = usePanel();
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { conversations, failed, reload } = useChat();
  const [starting, setStarting] = useState(false);
  const base = `/${panel.slug}/sohbet`;
  const chat = conversations?.find((c) => c.id === conversationId);

  if (panel.locked)
    return (
      <div className="p-6">
        <Alert title={t("Sohbet kapalı")}>
          {t("Firma hesabı kilitliyken sohbet kullanılamaz.")}
        </Alert>
      </div>
    );
  return (
    <div className="mx-auto h-[calc(100dvh-3.5rem)] min-h-96 w-full max-w-[90rem] p-3 md:h-auto md:flex-1">
      <h1 className="sr-only">{t("Sohbet")}</h1>
      <div className="flex h-full overflow-hidden rounded-shell bg-background shadow-(--shadow-shell) ring-1 ring-border/70">
        <div
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-border lg:flex lg:w-[21.25rem] lg:border-r",
            conversationId ? "hidden" : "flex",
          )}
        >
          <ConversationList base={base} openId={conversationId} onNew={() => setStarting(true)} />
          <div className="flex border-t border-border">
            <SoundSettings />
            <ChatSettings />
          </div>
        </div>
        <div className={cn("min-w-0 flex-1", conversationId ? "flex" : "hidden lg:flex")}>
          {chat ? (
            <ChatThread
              key={chat.id}
              chat={chat}
              target={params.get("mesaj")}
              onLeft={() => navigate(base, { replace: true })}
            />
          ) : conversationId && conversations ? (
            <EmptyState
              className="m-auto"
              illustration="search"
              title={t("Bu sohbet açılamıyor")}
              description={t("Gruptan çıkarılmış olabilirsiniz ya da sohbet silinmiştir.")}
              action={
                <Button asChild variant="secondary">
                  <Link to={base}>{t("Sohbetlere dön")}</Link>
                </Button>
              }
            />
          ) : conversationId ? (
            <div className="m-auto flex flex-col items-center gap-3 p-6 text-sm text-foreground-muted">
              {failed ? (
                <>
                  <p role="alert">{t("Sohbet yüklenemedi.")}</p>
                  <Button variant="secondary" onClick={() => void reload()}>
                    {t("Yeniden dene")}
                  </Button>
                  <Button asChild variant="link">
                    <Link to={base}>{t("Sohbetlere dön")}</Link>
                  </Button>
                </>
              ) : (
                t("Yükleniyor…")
              )}
            </div>
          ) : (
            !failed && (
              <EmptyState
                className="m-auto"
                illustration="people"
                title={t("Bir sohbet seçin")}
                description={t("Soldan bir konuşma açın ya da ekibinizden birine yazın.")}
              />
            )
          )}
        </div>
      </div>
      <NewChatDialog
        open={starting}
        onOpenChange={setStarting}
        onStarted={(id) => navigate(`${base}/${id}`)}
      />
    </div>
  );
}

function ConversationList({
  base,
  openId,
  onNew,
}: {
  base: string;
  openId?: string;
  onNew: () => void;
}) {
  const panel = usePanel();
  const { conversations, failed, reload } = useChat();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ query: string; rows: Hit[] | null }>();
  const url = useSignedUrls(
    "avatars",
    (conversations ?? []).flatMap((c) =>
      c.direct ? c.members.filter((m) => m.user_id !== panel.userId).map((m) => m.avatar_path) : [],
    ),
  );
  const q = query.trim();
  const [filter, setFilter] = useState<Filter>("all");
  // "Mentions" and "saved" list messages instead of conversations.
  const listed = filter === "mentions" || filter === "saved" ? filter : null;
  const [messages, setMessages] = useState<{ of: Filter; rows: Hit[] | null }>();
  const [saves, setSaves] = useState(0);
  useEffect(() => {
    const changed = () => setSaves((n) => n + 1);
    window.addEventListener(SAVED_CHANGED, changed);
    return () => window.removeEventListener(SAVED_CHANGED, changed);
  }, []);
  useEffect(() => {
    if (!listed) return;
    let live = true;
    void supabase
      .rpc(listed === "saved" ? "chat_saved" : "chat_mentions", { p_tenant_id: panel.tenantId })
      .then(({ data, error }) => {
        if (live) setMessages({ of: listed, rows: error ? null : ((data ?? []) as Hit[]) });
      });
    return () => {
      live = false;
    };
    // The list changes when a message arrives, so does who was mentioned.
  }, [listed, panel.tenantId, conversations, saves]);
  const drafts = useDrafts();
  const [by, setBy] = useState("any");
  const [since, setSince] = useState("0");
  const [withFile, setWithFile] = useState(false);
  const scheduled = filter === "scheduled";
  const narrowed = by !== "any" || since !== "0" || withFile;
  const searching = (q.length >= 2 || narrowed) && !listed && !scheduled;
  // What the answer on screen was asked with.
  const asked = [q, by, since, withFile].join("|");
  const writers = new Map(
    (conversations ?? []).flatMap((c) =>
      c.members.flatMap((m) => (m.name ? [[m.user_id, m.name] as const] : [])),
    ),
  );
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("chat_search", {
        p_tenant_id: panel.tenantId,
        p_query: q,
        p_author: by === "any" ? null : by,
        p_since: since === "0" ? null : new Date(Date.now() - +since * 86_400_000).toISOString(),
        p_files: withFile,
      });
      if (live) setHits({ query: asked, rows: error ? null : (data as Hit[]) });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [asked, q, by, since, withFile, searching, panel.tenantId]);

  const name = (c: Conversation) => conversationName(c, panel.userId);
  // The open conversation stays listed, or reading it would take it away.
  const inFilter = (c: Conversation) =>
    filter === "groups" ? !c.direct : filter !== "unread" || c.unread > 0 || c.id === openId;
  const shown = (listed || scheduled ? [] : (conversations ?? []))
    .filter(
      (c) =>
        inFilter(c) &&
        (!q || matches(`${name(c)} ${c.members.map((m) => m.name ?? "").join(" ")}`, q)),
    )
    // Pinned first; the order within stays the server's (newest first).
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  const found =
    hits?.query === asked
      ? hits.rows &&
        hits.rows.filter((h) => {
          const c = conversations?.find((x) => x.id === h.conversation_id);
          return filter === "all" || (!!c && inFilter(c));
        })
      : undefined;
  const rows = messages?.of === listed ? messages.rows : undefined;
  const inList = rows?.filter((h) => !q || matches(`${h.author_name ?? ""} ${h.body ?? ""}`, q));
  const hitRows = (rows: Hit[]) => (
    <ul className="flex flex-col gap-0.5">
      {rows.map((h) => {
        const c = conversations?.find((x) => x.id === h.conversation_id);
        return (
          <li key={h.id}>
            <Link
              to={`${base}/${h.conversation_id}?mesaj=${h.id}`}
              className="flex flex-col gap-0.5 rounded-[12px] px-2 py-2 hover:bg-surface-muted"
            >
              <span className="flex justify-between gap-2 text-xs text-foreground-muted">
                <span className="truncate">
                  {h.author_name ?? UNKNOWN_PERSON}
                  {c && !c.direct ? ` · ${name(c)}` : ""}
                </span>
                <span className="shrink-0">{listTime(h.created_at)}</span>
              </span>
              <span className="line-clamp-2 text-sm break-words">
                {h.body ? excerpt(h.body, q) : t("Dosya")}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 pr-3 pl-4">
        <p aria-hidden className="font-heading text-lg font-semibold tracking-[-0.01em]">
          {t("Sohbet")}
        </p>
        <Button size="sm" onClick={onNew}>
          <SquarePen />
          {t("Yeni sohbet")}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3 pb-3">
        <Input
          type="search"
          aria-label={t("Kişi, grup veya mesaj ara")}
          placeholder={t("Ara")}
          value={query}
          maxLength={100}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <SelectTrigger aria-label={t("Sohbetleri süz")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FILTERS.map((key) => {
              const [Icon, label] = FILTER_LABELS[key];
              return (
                <SelectItem key={key} value={key}>
                  <span className="flex items-center gap-2">
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>
      {!listed && !scheduled && (q || narrowed) && (
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 px-3 pb-3">
          <Select value={by} onValueChange={setBy}>
            <SelectTrigger aria-label={t("Kimden")} className="min-w-0 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{t("Herkesten")}</SelectItem>
              {[...writers].map(([id, writer]) => (
                <SelectItem key={id} value={id}>
                  {writer}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={since} onValueChange={setSince}>
            <SelectTrigger aria-label={t("Tarih")} className="min-w-0 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SINCE.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="icon"
            variant={withFile ? "primary" : "secondary"}
            aria-pressed={withFile}
            aria-label={t("Dosyalı")}
            title={t("Dosyalı")}
            onClick={() => setWithFile(!withFile)}
          >
            <Paperclip />
          </Button>
        </div>
      )}
      <nav aria-label={t("Sohbetler")} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {failed && !conversations && (
          <Alert title={t("Sohbetler yüklenemedi")} className="mx-1">
            <button type="button" className="underline" onClick={() => void reload()}>
              {t("Yeniden dene")}
            </button>
          </Alert>
        )}
        {!conversations && !failed && (
          <p className="px-2 py-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        )}
        {conversations?.length === 0 && (
          <p className="px-2 py-3 text-sm leading-relaxed text-foreground-muted">
            {t(
              "Henüz sohbetiniz yok. “Yeni sohbet” ile panel kullanan bir çalışma arkadaşınıza yazın ya da grup kurun.",
            )}
          </p>
        )}
        <ul className="flex flex-col gap-0.5">
          {shown.map((c) => {
            const unread = c.unread > 0;
            return (
              <li key={c.id}>
                <Link
                  to={`${base}/${c.id}`}
                  aria-current={c.id === openId ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-[12px] px-2 py-2.5 transition-colors duration-(--duration-micro)",
                    c.id === openId ? "bg-accent-soft" : "hover:bg-surface-muted",
                  )}
                >
                  <ChatIcon chat={c} me={panel.userId} url={url} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}
                      >
                        {name(c)}
                      </span>
                      <span className="shrink-0 text-[0.6875rem] text-foreground-muted">
                        {listTime(c.last_message_at)}
                      </span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-xs",
                          unread ? "text-foreground" : "text-foreground-muted",
                        )}
                      >
                        {drafts(c.id) && c.id !== openId ? (
                          <>
                            <span className="font-medium text-danger">{t("Taslak:")} </span>
                            {drafts(c.id)}
                          </>
                        ) : c.last ? (
                          previewText(c.last, c.direct)
                        ) : (
                          t("Henüz mesaj yok")
                        )}
                      </span>
                      {c.pinned && (
                        <Pin
                          role="img"
                          aria-label={t("Sabitlenmiş sohbet")}
                          className="size-3.5 shrink-0 text-foreground-muted"
                        />
                      )}
                      {c.muted && (
                        <BellOff
                          aria-label={t("Sessizde")}
                          className="size-3.5 shrink-0 text-foreground-muted"
                        />
                      )}
                      {unread && (
                        <span
                          className={cn(
                            "grid h-[1.125rem] min-w-[1.125rem] shrink-0 place-items-center rounded-full px-1 text-[0.6875rem] font-semibold tabular-nums",
                            c.muted ? "bg-border text-foreground" : "bg-primary text-on-primary",
                          )}
                        >
                          {c.unread > 99 ? "99+" : c.unread}
                          <span className="sr-only"> {t("okunmamış mesaj")}</span>
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {scheduled && (
          <ScheduledList
            base={base}
            nameOf={(id) => {
              const c = conversations?.find((x) => x.id === id);
              return c ? name(c) : "";
            }}
          />
        )}
        {filter !== "all" &&
          filter !== "scheduled" &&
          !listed &&
          !!conversations?.length &&
          shown.length === 0 &&
          !q && <p className="px-2 py-3 text-sm text-foreground-muted">{EMPTY[filter]}</p>}
        {listed &&
          (inList === undefined ? (
            <p className="px-2 py-3 text-sm text-foreground-muted">
              {rows === null ? t("Mesajlar yüklenemedi.") : t("Yükleniyor…")}
            </p>
          ) : inList.length === 0 ? (
            <p className="px-2 py-3 text-sm text-foreground-muted">
              {q ? t("Eşleşen mesaj yok") : EMPTY[listed]}
            </p>
          ) : (
            hitRows(inList)
          ))}
        {searching && (
          <section aria-label={t("Mesajlar")} className="mt-3">
            <p className="px-2 pb-1 text-xs font-medium text-foreground-muted">
              {found === undefined
                ? t("Mesajlar aranıyor…")
                : found === null
                  ? t("Mesajlarda arama yapılamadı")
                  : found.length === 0
                    ? t("Eşleşen mesaj yok")
                    : found.length === 50
                      ? t("Mesajlar (en yeni 50)")
                      : t("Mesajlar ({count})", { count: found.length })}
            </p>
            {found && hitRows(found)}
          </section>
        )}
      </nav>
    </>
  );
}

/** The part of a long message around the first match. */
function excerpt(body: string, q: string) {
  const at = body.toLocaleLowerCase("tr").indexOf(q.toLocaleLowerCase("tr"));
  return at > 60 ? `…${body.slice(at - 30)}` : body;
}
