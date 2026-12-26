import { t } from "@motivera/ui/i18n";
import { Button, Popover, PopoverContent, PopoverTrigger, toast } from "@motivera/ui";
import { Flag } from "@motivera/ui/icons";
import { type News, NewsItem, NewsStrip } from "@motivera/ui/system-news";
import { useEffect, useState } from "react";
import { NEWS_CHANGED, type PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface PanelNews extends News {
  id: string;
  published_at: string;
  /** HQ keeps it as a strip above every page for now. */
  important: boolean;
  seen: boolean;
}

/** What Motivera announced to this firm (doc §18). A new one arrives while the panel is open. */
export function useSystemNews(panel: PanelState, enabled: boolean) {
  const { tenantId } = panel;
  const [news, setNews] = useState<PanelNews[]>([]);
  const [open, setOpen] = useState(false);
  // Still marked as new while the list that marks them read is open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = () =>
      void supabase.rpc("system_news", { p_tenant_id: tenantId }).then(({ data }) => {
        if (!cancelled && Array.isArray(data)) setNews(data as PanelNews[]);
      });
    load();
    window.addEventListener(NEWS_CHANGED, load);
    return () => {
      cancelled = true;
      window.removeEventListener(NEWS_CHANGED, load);
    };
  }, [enabled, tenantId]);

  async function read(ids: string[]) {
    if (ids.length === 0) return;
    const mark = (seen: boolean) =>
      setNews((all) => all.map((n) => (ids.includes(n.id) ? { ...n, seen } : n)));
    mark(true);
    const { error } = await supabase.rpc("read_system_news", { p_tenant_id: tenantId, p_ids: ids });
    if (error) {
      mark(false);
      toast.error(t("Duyuru okundu sayılamadı, yeniden deneyin."));
    }
  }
  function show(next: boolean) {
    setOpen(next);
    if (!next) return;
    const ids = news.filter((n) => !n.seen).map((n) => n.id);
    setFresh(new Set(ids));
    void read(ids);
  }
  return { news, open, show, fresh, read };
}
type SystemNews = ReturnType<typeof useSystemNews>;

/** "Yenilikler" in the top bar; not there until Motivera has announced something. */
export function SystemNewsButton({ state }: { state: SystemNews }) {
  const { news, open, show, fresh } = state;
  const unread = news.filter((n) => !n.seen).length;
  if (news.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          aria-label={unread ? t("Yenilikler, {unread} okunmamış", { unread }) : t("Yenilikler")}
          className="relative rounded-full"
        >
          <Flag />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-on-primary">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={t("Yenilikler")}
        className="w-[min(26rem,calc(100vw-2rem))] p-0"
      >
        <div className="border-b border-border px-4 py-3">
          <h2 className="font-heading text-sm font-semibold">{t("Yenilikler")}</h2>
          <p className="text-[0.8125rem] text-foreground-muted">
            {t("Motivera'daki yeni özellikler, değişiklikler ve bakım haberleri")}
          </p>
        </div>
        <ul
          tabIndex={0}
          aria-label={t("Duyurular")}
          className="max-h-[min(32rem,65vh)] divide-y divide-border overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          {news.map((n) => (
            <li key={n.id}>
              <NewsItem news={n} at={n.published_at} fresh={fresh.has(n.id)} />
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** The newest important one the person has not read, above every page. */
export function SystemNewsStrip({ state }: { state: SystemNews }) {
  const n = state.news.find((x) => x.important && !x.seen);
  if (!n) return null;
  return (
    <div className="mx-auto w-full max-w-[90rem] px-4 pt-5 sm:px-6">
      <NewsStrip
        news={n}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => void state.read([n.id])}>
              {t("Kapat", undefined, "close")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => state.show(true)}>
              {t("Tamamını oku")}
            </Button>
          </>
        }
      />
    </div>
  );
}
