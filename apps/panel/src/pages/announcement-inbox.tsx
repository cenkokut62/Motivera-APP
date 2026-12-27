import { EmptyState, Input, Tabs, TabsList, TabsTrigger, toast } from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Details } from "./announcement-links";
import { Row, Split } from "./announcement-parts";
import { AnnouncementReader } from "./announcement-reader";
import { matches } from "./audience";

export interface Mine {
  id: string;
  title: string;
  published_at: string;
  require_ack: boolean;
  kind: string;
  read_at: string | null;
  acked_at: string | null;
  pinned: boolean;
}
export interface Opened extends Mine {
  body: string;
}

const short = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });

/** "Bana gelen": nothing opens by itself, because opening marks it as read. */
export function Inbox({
  mine,
  asked,
  onChanged,
}: {
  mine: Mine[];
  /** Announcement a link or notification asked for. */
  asked: { id: string; at: number } | undefined;
  onChanged: () => void;
}) {
  const [picked, setPicked] = useState<string>();
  const [opened, setOpened] = useState<{ row: Opened; details?: Details }>();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef<string>(undefined);

  const show = useCallback(
    async (id: string) => {
      latest.current = id;
      setPicked(id);
      setOpen(true);
      const [a, b] = await Promise.all([
        supabase.rpc("open_announcement", { p_id: id }),
        supabase.rpc("announcement_details", { p_id: id }),
      ]);
      if (latest.current !== id) return;
      const row = (a.data as Opened[] | null)?.[0];
      if (a.error || !row) {
        setPicked(undefined);
        setOpen(false);
        return toast.error(t("Duyuru açılamadı"));
      }
      if (b.error) toast.error(t("Ekler yüklenemedi"));
      setOpened({ row, details: b.data as unknown as Details | undefined });
      onChanged();
    },
    [onChanged],
  );
  useEffect(() => {
    if (asked) void show(asked.id);
  }, [asked, show]);

  async function ack(id: string) {
    setBusy(true);
    const { error } = await supabase.rpc("ack_announcement", { p_id: id });
    setBusy(false);
    if (error) return toast.error(t("Onaylanamadı"));
    toast.success(t("Okudum olarak işaretlendi"));
    void show(id);
  }

  if (mine.length === 0) return <EmptyState title={t("Henüz duyuru yok")} />;
  const shown = mine.filter(
    (a) =>
      (filter === "all" || (filter === "unread" ? !a.read_at : a.require_ack && !a.acked_at)) &&
      matches(a.title, query),
  );
  const item = opened?.row.id === picked ? opened : undefined;

  return (
    <Split
      open={open}
      onBack={() => setOpen(false)}
      list={
        <div className="flex flex-col gap-3">
          <Input
            type="search"
            placeholder={t("Duyurularda ara")}
            aria-label={t("Duyurularda ara")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList className="[&>button]:flex-1 [&>button]:justify-center [&>button]:px-2 [&>button]:text-xs">
              <TabsTrigger value="all">{t("Tümü")}</TabsTrigger>
              <TabsTrigger value="unread">{t("Okunmamış")}</TabsTrigger>
              <TabsTrigger value="ack">{t("Onay isteyen")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <ul className="divide-y divide-border">
            {shown.map((a) => (
              <Row
                key={a.id}
                id={a.id}
                kind={a.kind}
                title={a.title}
                date={short.format(new Date(a.published_at))}
                pinned={a.pinned}
                unread={!a.read_at}
                active={a.id === picked}
                onClick={() => void show(a.id)}
              />
            ))}
          </ul>
          {shown.length === 0 && (
            <p className="text-sm text-foreground-muted">{t("Duyuru yok.")}</p>
          )}
        </div>
      }
      detail={
        !item ? (
          <p className="py-16 text-center text-sm text-foreground-muted">
            {picked ? t("Yükleniyor…") : t("Okumak için soldan bir duyuru seçin.")}
          </p>
        ) : (
          <AnnouncementReader
            row={item.row}
            details={item.details}
            busy={busy}
            onAck={() => void ack(item.row.id)}
          />
        )
      }
    />
  );
}
