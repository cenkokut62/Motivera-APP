import { Button } from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import { Check, FileClock } from "@motivera/ui/icons";
import { supabase } from "../lib/supabase";
import { PdfPane } from "./pdf-pane";

export interface Mine {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  requires_ack: boolean;
  valid_until: string | null;
  version: number;
  file_path: string;
  file_name: string;
  updated_at: string;
  acked_at: string | null;
  note: string | null;
}
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const day = (value: string) => dateFmt.format(new Date(value));
const until = (value: string) => dateFmt.format(new Date(`${value}T00:00:00`));

export async function download(path: string) {
  const { data, error } = await supabase.storage.from("library").download(path);
  if (error || !data) throw error ?? new Error("empty"); // i18n-stored
  return data;
}

/** A published document as its reader sees it: in the library and in a chat. */
export function DocumentReader({
  doc,
  busy,
  onAck,
}: {
  doc: Mine;
  busy: boolean;
  onAck: () => void;
}) {
  return (
    <section aria-label={doc.title} className="flex min-w-0 flex-col gap-4">
      <div className="min-w-0">
        <h2 className="font-heading text-xl font-semibold break-words">{doc.title}</h2>
        <p className="text-sm text-foreground-muted">
          {t("Sürüm {version}", { version: doc.version })}, {day(doc.updated_at)},{" "}
          {doc.valid_until
            ? t("{date} tarihine kadar geçerli", { date: until(doc.valid_until) })
            : t("Süresiz")}
        </p>
        {doc.description && <p className="mt-1 text-sm">{doc.description}</p>}
      </div>
      {doc.note && doc.version > 1 && (
        <p className="flex items-start gap-2 text-sm">
          <FileClock aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          {t("Bu sürümde değişen: {note}", { note: doc.note })}
        </p>
      )}
      <PdfPane id={doc.file_path} name={doc.file_name} load={() => download(doc.file_path)} />
      {doc.requires_ack && (
        <div className="bg-surface sm:sticky sm:bottom-0 sm:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background py-3 pr-3 pl-5 shadow-lg">
            <span className="text-sm text-foreground-muted">
              {doc.acked_at
                ? t("Bu sürümü onayladınız.")
                : t("Okuduktan sonra onaylayın. Onayınız sürümle birlikte kaydedilir.")}
            </span>
            {!doc.acked_at && (
              <Button disabled={busy} onClick={onAck}>
                <Check aria-hidden />
                {t("Okudum, onayladım")}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
