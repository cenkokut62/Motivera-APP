import { t } from "@motivera/ui/i18n";
import { ArrowRight, Paperclip } from "lucide-react";
import { AnnouncementCover } from "./announcement-cover";
import { AnnouncementIcon } from "./announcement-icon";
import { LINK_META, type LinkItem, Publisher, type PublisherInfo } from "./announcement-links";
import { KIND_LABEL, type Kind } from "./announcements";
import { PhoneFrame } from "./phone-frame";
import { RichText } from "./rich-editor";

/** What the recipient sees on the phone: cover, type, title, publisher, text, attachments and confirmation. */
export function AnnouncementPreview({
  kind,
  title,
  body,
  ack,
  publisher,
  files = [],
  links = [],
}: {
  kind: Kind;
  title: string;
  body: string;
  ack: boolean;
  publisher?: PublisherInfo | null;
  files?: string[];
  links?: LinkItem[];
}) {
  return (
    <aside
      aria-label={t("Önizleme")}
      className="flex flex-col gap-2 lg:sticky lg:top-0 lg:self-start"
    >
      <span className="text-xs font-medium text-foreground-muted">
        {t("Telefonda böyle görünür")}
      </span>
      <PhoneFrame label={t("Telefonda böyle görünür")} className="">
        <AnnouncementCover kind={kind} className="shrink-0" />
        <div className="flex flex-col gap-3 px-4 py-4">
          <span className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-foreground-muted">
            <AnnouncementIcon kind={kind} className="size-4" />
            {KIND_LABEL[kind]}
          </span>
          <h3 className="font-heading text-base leading-snug font-semibold break-words">
            {title.trim() || t("Duyuru başlığı")}
          </h3>
          {publisher && <Publisher by={publisher} small />}
          {body.trim() ? (
            <RichText markdown={body} />
          ) : (
            <p className="text-sm text-foreground-muted">{t("Metin burada görünür.")}</p>
          )}
          {files.map((name, i) => (
            <span key={i} className="flex items-center gap-2 text-xs text-primary">
              <Paperclip className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{name}</span>
            </span>
          ))}
          {links.map((l) => {
            const Icon = LINK_META[l.kind].icon;
            return (
              <span
                key={l.kind + l.id}
                className="flex items-center gap-2 rounded-control border border-border p-2 text-xs"
              >
                <Icon className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{l.title}</span>
                <ArrowRight className="size-3.5 shrink-0" />
              </span>
            );
          })}
          {ack && (
            <span className="mt-1 grid h-9 shrink-0 place-items-center rounded-md bg-primary text-sm font-medium text-on-primary">
              {t("Okudum, anladım")}
            </span>
          )}
        </div>
      </PhoneFrame>
    </aside>
  );
}
