import { dateLocale, t } from "@motivera/ui/i18n";
import { Button, Popover, PopoverContent, PopoverTrigger, cn } from "@motivera/ui";
import { Bell } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { waitingChanged } from "../lib/waiting";
import { useNavigate } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { type Notification, describe } from "./notification-text";

const rel = new Intl.RelativeTimeFormat(dateLocale(), { numeric: "auto" });
function ago(iso: string) {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (Math.abs(min) < 60) return rel.format(min, "minute");
  if (Math.abs(min) < 1440) return rel.format(Math.round(min / 60), "hour");
  return rel.format(Math.round(min / 1440), "day");
}

/** Bell in the top bar: the signed-in person's in-app notifications (doc §12), live through Realtime. */
export function NotificationBell() {
  const panel = usePanel();
  const navigate = useNavigate();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const unread = items.filter((n) => !n.read_at).length;

  const load = useCallback(() => {
    supabase
      .from("notifications")
      .select("id, kind, data, created_at, read_at")
      .eq("tenant_id", panel.tenantId)
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data }) => data && setItems(data as unknown as Notification[]));
  }, [panel.tenantId]);

  useEffect(() => {
    load();
    // RLS limits the stream to the person's own rows.
    const channel = supabase
      .channel(`notifications-${panel.userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications" },
        (change) => {
          load();
          if (change.eventType === "INSERT") waitingChanged();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load, panel.userId]);

  async function markRead(ids: string[]) {
    setItems((all) =>
      all.map((n) => (ids.includes(n.id) ? { ...n, read_at: new Date().toISOString() } : n)),
    );
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", ids);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          aria-label={unread ? t("Bildirimler, {unread} okunmamış", { unread }) : t("Bildirimler")}
          className="relative rounded-full"
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-on-primary">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="font-heading text-sm font-semibold">{t("Bildirimler")}</span>
          {unread > 0 && (
            <button
              type="button"
              className="text-sm text-primary hover:underline"
              onClick={() => markRead(items.filter((n) => !n.read_at).map((n) => n.id))}
            >
              {t("Tümünü okundu say")}
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-foreground-muted">
            {t("Henüz bildiriminiz yok.")}
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto">
            {items.map((n) => {
              const d = describe(n);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.read_at) void markRead([n.id]);
                      setOpen(false);
                      navigate(`/${panel.slug}/${d.to}`);
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-surface-muted",
                      "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1.5 size-2 shrink-0 rounded-full",
                        n.read_at ? "bg-transparent" : "bg-primary",
                      )}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={cn(!n.read_at && "font-medium")}>{d.title}</span>
                      {d.text && (
                        <span className="whitespace-pre-line text-foreground-muted">{d.text}</span>
                      )}
                      <span className="text-xs text-foreground-muted">{ago(n.created_at)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
