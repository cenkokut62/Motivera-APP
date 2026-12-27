import { Button } from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import { Check } from "lucide-react";
import { AnnouncementIcon } from "./announcement-icon";
import type { Opened } from "./announcement-inbox";
import { Attachments, type Details, Publisher } from "./announcement-links";
import { Section } from "./announcement-parts";
import { PollBox } from "./announcement-poll";
import { KIND_LABEL, asKind, readingMinutes } from "./announcements";
import { AUDIENCES } from "./audience";
import { RichText } from "./rich-editor";

const long = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });

/** One announcement as its reader sees it: in the inbox and in a chat. */
export function AnnouncementReader({
  row,
  details,
  busy,
  onAck,
}: {
  row: Opened;
  details?: Details;
  busy: boolean;
  onAck: () => void;
}) {
  return (
    <>
      <header className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <AnnouncementIcon kind={row.kind} className="size-11" />
          <span className="text-sm font-medium text-primary">{KIND_LABEL[asKind(row.kind)]}</span>
        </div>
        <h2 className="font-heading text-3xl leading-tight font-semibold text-balance break-words">
          {row.title}
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-y border-border py-4">
          {details?.publisher && <Publisher by={details.publisher} />}
          <dl className="flex flex-wrap divide-x divide-border text-sm">
            {[
              [t("Yayın"), long.format(new Date(row.published_at))],
              [t("Kime"), details && AUDIENCES[details.audience].label],
              [t("Okuma süresi"), t("{count} dk", { count: readingMinutes(row.body) })],
            ].map(
              ([label, value]) =>
                value && (
                  <div key={label} className="px-4 first:pl-0 last:pr-0">
                    <dt className="text-xs text-foreground-muted">{label}</dt>
                    <dd className="font-medium">{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </div>
      </header>
      <RichText markdown={row.body} className="max-w-[68ch] text-base leading-7" />
      {details && details.files.length + details.links.length > 0 && (
        <Section title={t("Ekler ve bağlantılar")}>
          <Attachments details={details} />
        </Section>
      )}
      <PollBox key={row.id} id={row.id} />
      {row.require_ack && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t-2 border-primary bg-surface py-4">
          <p className="flex items-center gap-2 text-sm">
            {row.acked_at && <Check className="size-4 text-success" />}
            {row.acked_at
              ? t("{date} tarihinde onayladınız.", {
                  date: long.format(new Date(row.acked_at)),
                })
              : t("Okuduysanız onaylayın; yayınlayan bunu görür.")}
          </p>
          {!row.acked_at && (
            <Button onClick={onAck} disabled={busy}>
              <Check />
              {t("Okudum, anladım")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
