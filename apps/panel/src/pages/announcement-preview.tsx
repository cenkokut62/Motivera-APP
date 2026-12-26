import { t } from "@motivera/ui/i18n";
import { AnnouncementCover } from "./announcement-cover";
import { AnnouncementIcon } from "./announcement-icon";
import { KIND_LABEL, type Kind } from "./announcements";
import { RichText } from "./rich-editor";

/** What the recipient sees on the phone: cover, type, title, formatted text and the confirmation button. */
export function AnnouncementPreview({
  kind,
  title,
  body,
  ack,
}: {
  kind: Kind;
  title: string;
  body: string;
  ack: boolean;
}) {
  return (
    <aside
      aria-label={t("Önizleme")}
      className="flex flex-col gap-2 lg:sticky lg:top-0 lg:self-start"
    >
      <span className="text-xs font-medium text-foreground-muted">
        {t("Telefonda böyle görünür")}
      </span>
      <div className="rounded-[2rem] border border-border bg-surface p-2.5 shadow-sm">
        <div className="flex max-h-[34rem] flex-col overflow-hidden rounded-[1.5rem] bg-background">
          <AnnouncementCover kind={kind} />
          <div className="flex flex-col gap-2 overflow-y-auto px-4 py-4">
            <span className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-foreground-muted">
              <AnnouncementIcon kind={kind} className="size-4" />
              {KIND_LABEL[kind]}
            </span>
            <h3 className="font-heading text-base leading-snug font-semibold">
              {title.trim() || t("Duyuru başlığı")}
            </h3>
            {body.trim() ? (
              <RichText markdown={body} />
            ) : (
              <p className="text-sm text-foreground-muted">{t("Metin burada görünür.")}</p>
            )}
            {ack && (
              <span className="mt-1 grid h-9 place-items-center rounded-md bg-primary text-sm font-medium text-on-primary">
                {t("Okudum, anladım")}
              </span>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
