import { t } from "@motivera/ui/i18n";
import { toast } from "@motivera/ui";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";
import { previewText } from "../pages/chat-format";
import { ring, shouldRing, unlockSound } from "./chat-sound";
import type { PanelState } from "./panel";
import { supabase } from "./supabase";

export interface ChatMember {
  user_id: string;
  /** The personnel record, if there is one. */
  employee_id?: string | null;
  name: string | null;
  avatar_path: string | null;
  /** Title and department. */
  detail: string | null;
  manager: boolean;
  /** Still has panel access. */
  active: boolean;
  last_read_at: string;
}
export interface Conversation {
  id: string;
  /** Kept at the top of this person's list. */
  pinned?: boolean;
  title: string | null;
  direct: boolean;
  last_message_at: string;
  last: {
    id: string;
    mine: boolean;
    author: string | null;
    body: string | null;
    deleted: boolean;
    created_at: string;
    files: number;
  } | null;
  unread: number;
  muted: boolean;
  manageable: boolean;
  members: ChatMember[];
  about: string | null;
  photo_path: string | null;
  send_admins_only: boolean;
  info_admins_only: boolean;
  add_admins_only: boolean;
}
/** Broadcast from the database: ids only. "resync" is local, after a (re)connect. */
export interface ChatEvent {
  type: "message" | "edit" | "read" | "typing" | "change" | "ack" | "resync";
  conversation?: string;
  message?: string;
  user?: string;
  at?: string;
  /** On a reply in a thread: the first message, and who is told of replies. */
  thread?: string;
  followers?: string[];
}

interface ChatState {
  /** undefined until loaded. */
  conversations?: Conversation[];
  failed: boolean;
  unread: number;
  reload: () => Promise<void>;
  listen: (fn: (e: ChatEvent) => void) => () => void;
  /** People on approved leave today, with the day they are back (null when far off). */
  away: Map<string, string | null>;
  /** People with a panel open right now. */
  online: Set<string>;
  reloadAway: () => Promise<void>;
  /** The conversation on screen: its waiting toast goes away. */
  dismiss: (id: string) => void;
}

const ChatContext = createContext<ChatState>({
  failed: false,
  unread: 0,
  reload: async () => {},
  listen: () => () => {},
  away: new Map(),
  online: new Set(),
  reloadAway: async () => {},
  dismiss: () => {},
});
export const useChat = () => useContext(ChatContext);

export function conversationName(c: Conversation, me: string): string {
  if (!c.direct) return c.title ?? "";
  return c.members.find((m) => m.user_id !== me)?.name ?? t("Eski kullanıcı");
}

/** Conversations, unread count and the one realtime channel of the chat, for every page of the panel. */
export function ChatProvider({ panel, children }: { panel: PanelState; children: ReactNode }) {
  const { tenantId, userId, slug, revision } = panel;
  const locked = panel.locked || !panel.features.has("chat");
  const navigate = useNavigate();
  const [conversations, setConversations] = useState<Conversation[]>();
  const [failed, setFailed] = useState(false);
  const listeners = useRef(new Set<(e: ChatEvent) => void>());
  const announce = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const reload = useCallback(async () => {
    if (locked) return;
    const { data, error } = await supabase.rpc("chat_list", { p_tenant_id: tenantId });
    // Silent on other pages; the chat page says it.
    setFailed(!!error);
    if (error) return;
    const list = data as Conversation[];
    setConversations(list);
    // The chat page shows new messages in its list; a toast would cover the writing box.
    const onPage =
      document.visibilityState === "visible" &&
      window.location.pathname.startsWith(`/${slug}/sohbet`);
    for (const id of announce.current) {
      const c = list.find((x) => x.id === id);
      if (!c?.last || c.muted || c.unread === 0 || onPage) continue;
      toast(conversationName(c, userId), {
        id: `chat-${id}`,
        description: previewText(c.last, c.direct),
        action: { label: t("Aç"), onClick: () => navigate(`/${slug}/sohbet/${id}`) },
      });
    }
    announce.current.clear();
  }, [tenantId, userId, slug, locked, navigate]);

  useEffect(() => {
    void reload();
  }, [reload, revision]);

  const latest = useRef(reload);
  latest.current = reload;
  const known = useRef(conversations);
  known.current = conversations;
  useEffect(() => unlockSound(), []);
  useEffect(() => {
    if (locked) return;
    const emit = (e: ChatEvent) => listeners.current.forEach((fn) => fn(e));
    // A burst of events asks for the list once.
    const soon = () => {
      timer.current ??= setTimeout(() => {
        timer.current = undefined;
        void latest.current();
      }, 250);
    };
    const resync = () => {
      emit({ type: "resync" });
      soon();
    };
    const visible = () => document.visibilityState === "visible" && resync();
    let live = true;
    const channel = supabase.channel(`tenant:${tenantId}:chat:${userId}`, {
      config: { private: true },
    });
    void supabase.realtime.setAuth().then(() => {
      if (!live) return;
      channel
        .on("broadcast", { event: "chat" }, ({ payload }) => {
          const e = payload as ChatEvent;
          emit(e);
          if (e.type === "typing" || e.type === "ack") return;
          if (
            e.type === "message" &&
            e.user !== userId &&
            e.conversation &&
            (!e.thread || e.followers?.includes(userId))
          ) {
            // The toast shows the last message of the conversation, which a reply is not.
            if (!e.thread) announce.current.add(e.conversation);
            // Rings from the broadcast itself: a hidden tab would delay anything after a timer.
            const rings = shouldRing({
              mine: false,
              muted: !!known.current?.find((c) => c.id === e.conversation)?.muted,
              watching:
                document.hasFocus() &&
                window.location.pathname.endsWith(`/sohbet/${e.conversation}`),
            });
            if (rings && e.message) void ring(e.message, e.conversation);
          }
          soon();
        })
        // Broadcasts sent while the connection was down are lost.
        .subscribe((status) => status === "SUBSCRIBED" && resync());
    });
    document.addEventListener("visibilitychange", visible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", visible);
      clearTimeout(timer.current);
      timer.current = undefined;
      void supabase.removeChannel(channel);
    };
  }, [tenantId, userId, locked]);

  const [away, setAway] = useState(new Map<string, string | null>());
  const reloadAway = useCallback(async () => {
    if (locked) return;
    const { data } = await supabase.rpc("chat_leave", { p_tenant_id: tenantId });
    if (data)
      setAway(
        new Map(
          (data as { user_id: string; back_on: string | null }[]).map((r) => [
            r.user_id,
            r.back_on,
          ]),
        ),
      );
  }, [tenantId, locked]);
  useEffect(() => {
    void reloadAway();
    // Asked again when the tab is looked at: leave changes by the day, not by the message.
    const visible = () => document.visibilityState === "visible" && void reloadAway();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [reloadAway, revision]);

  // "Last seen" for direct conversations: the open panel says so every two minutes.
  useEffect(() => {
    if (locked) return;
    const ping = () => void supabase.rpc("chat_ping", { p_tenant_id: tenantId }).then(() => {});
    ping();
    const timer = setInterval(ping, 120_000);
    return () => clearInterval(timer);
  }, [tenantId, locked]);

  // Who is online lives only in the realtime channel; nothing is stored.
  const [online, setOnline] = useState(new Set<string>());
  useEffect(() => {
    if (locked) return;
    let live = true;
    const channel = supabase.channel(`tenant:${tenantId}:online`, {
      config: { private: true, presence: { key: userId } },
    });
    void supabase.realtime.setAuth().then(() => {
      if (!live) return;
      channel
        .on("presence", { event: "sync" }, () =>
          setOnline(new Set(Object.keys(channel.presenceState()))),
        )
        .subscribe((status) => status === "SUBSCRIBED" && void channel.track({}));
    });
    return () => {
      live = false;
      void supabase.removeChannel(channel);
    };
  }, [tenantId, userId, locked]);

  const listen = useCallback((fn: (e: ChatEvent) => void) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);
  const dismiss = useCallback((id: string) => void toast.dismiss(`chat-${id}`), []);
  const value = useMemo(
    () => ({
      conversations,
      failed,
      unread: (conversations ?? []).reduce((n, c) => n + (c.muted ? 0 : c.unread), 0),
      reload,
      listen,
      away,
      online,
      reloadAway,
      dismiss,
    }),
    [conversations, failed, reload, listen, away, online, reloadAway, dismiss],
  );
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

const signed = new Map<string, { url: string; until: number }>();

/** Signed URLs by path, shared between screens; paths the person may not read are left out. */
export function useSignedUrls(bucket: string, paths: (string | null | undefined)[]) {
  const key = [...new Set(paths.filter(Boolean))].sort().join("|");
  const [, redraw] = useState(0);
  // Links last an hour: a tab left open asks again before they run out.
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setAgain((n) => n + 1), 10 * 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const now = Date.now();
    const missing = key
      .split("|")
      .filter((p) => p && (signed.get(`${bucket}/${p}`)?.until ?? 0) < now);
    if (missing.length === 0) return;
    let live = true;
    void supabase.storage
      .from(bucket)
      .createSignedUrls(missing, 3600)
      .then(({ data }) => {
        for (const d of data ?? [])
          if (d.path && d.signedUrl)
            signed.set(`${bucket}/${d.path}`, { url: d.signedUrl, until: now + 50 * 60_000 });
        if (live) redraw((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, [bucket, key, again]);
  return (path: string | null | undefined) =>
    path ? signed.get(`${bucket}/${path}`)?.url : undefined;
}
