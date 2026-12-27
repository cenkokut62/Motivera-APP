import { Dialog, DialogContent, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { FileText, Megaphone } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import type { Details } from "./announcement-links";
import type { Opened } from "./announcement-inbox";
import { AnnouncementReader } from "./announcement-reader";
import type { Card } from "./chat-cards";
import { DocumentReader } from "./document-reader";

/** A shared document or announcement, read over the conversation; the chat stays where it is. */
export function RecordViewer({
  card,
  onClose,
  onChanged,
}: {
  card: Card;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [news, setNews] = useState<{ row: Opened; details?: Details }>();
  const [busy, setBusy] = useState(false);
  const announcement = card.kind === "announcement";
  const id = card.ref_id!;

  // Opening an announcement marks it read, as on its own page.
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.rpc("open_announcement", { p_id: id }),
      supabase.rpc("announcement_details", { p_id: id }),
    ]);
    const row = (a.data as Opened[] | null)?.[0];
    if (a.error || !row) {
      toast.error(t("Duyuru açılamadı"));
      return onClose();
    }
    if (b.error) toast.error(t("Ekler yüklenemedi"));
    setNews({ row, details: b.data as unknown as Details | undefined });
    onChanged();
  }, [id, onClose, onChanged]);
  useEffect(() => {
    if (announcement) void load();
    // Once for this record: the callbacks change with every message.
  }, [announcement, id]);

  async function ack() {
    setBusy(true);
    const { error } = announcement
      ? await supabase.rpc("ack_announcement", { p_id: id })
      : await supabase.rpc("ack_document", { p_document_id: id, p_version: card.info!.version! });
    setBusy(false);
    if (error?.code === "55000") {
      onChanged();
      return toast.error(t("Bu evrakın yeni sürümü yayınlandı"), {
        description: t("Yeni sürümü açıp okuduktan sonra onaylayın."),
      });
    }
    if (error) return toast.error(t("Onay kaydedilemedi"));
    toast.success(announcement ? t("Okudum olarak işaretlendi") : t("Okuduğunuz kaydedildi"));
    waitingChanged();
    if (announcement) await load();
    else onChanged();
  }

  const info = card.info!;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-4xl"
        icon={announcement ? Megaphone : FileText}
        title={announcement ? t("Duyuru") : t("Evrak")}
        aria-describedby={undefined}
      >
        {!announcement ? (
          <DocumentReader
            doc={{
              id,
              title: info.title,
              category: info.category ?? null,
              description: info.description ?? null,
              requires_ack: !!info.requires_ack,
              valid_until: info.valid_until ?? null,
              version: info.version!,
              file_path: info.file_path!,
              file_name: info.file_name!,
              updated_at: info.updated_at!,
              acked_at: info.acked ? info.updated_at! : null,
              note: info.note ?? null,
            }}
            busy={busy}
            onAck={() => void ack()}
          />
        ) : news ? (
          <AnnouncementReader
            row={news.row}
            details={news.details}
            busy={busy}
            onAck={() => void ack()}
          />
        ) : (
          <p className="py-16 text-center text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
