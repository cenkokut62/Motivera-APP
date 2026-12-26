import { t } from "@motivera/ui/i18n";
import { Button, cn } from "@motivera/ui";
import { Download, Eye, Maximize, Minus, Plus } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";

const WIDTHS = ["max-w-xl", "max-w-3xl", "max-w-5xl", "max-w-none"]; // i18n-stored

/**
 * A PDF read inside the page. `load` runs again when `id` changes. Phones cannot show a PDF in a frame, so
 * they get the open button only.
 */
export function PdfPane({
  id,
  name,
  load,
  fallback,
}: {
  id: string;
  /** File name of the download. */
  name: string;
  load: () => Promise<Blob>;
  /** Shown on a phone in place of the page, when the text is at hand. */
  fallback?: ReactNode;
}) {
  const [shown, setShown] = useState<{ id: string; url?: string; failed?: boolean }>({ id });
  const [width, setWidth] = useState(1);

  useEffect(() => {
    let url: string | undefined;
    let stale = false;
    load().then(
      (blob) => {
        if (stale) return;
        url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setShown({ id, url });
      },
      () => !stale && setShown({ id, failed: true }),
    );
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
    // `load` is a new function on every render; `id` says when the file changes.
  }, [id]);

  const url = shown.id === id ? shown.url : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-1">
        <div className="flex gap-1 max-lg:hidden">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("Küçült")}
            disabled={width === 0}
            onClick={() => setWidth(width - 1)}
          >
            <Minus aria-hidden />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("Büyüt")}
            disabled={width === WIDTHS.length - 1}
            onClick={() => setWidth(width + 1)}
          >
            <Plus aria-hidden />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("Tam genişlik")}
            onClick={() => setWidth(WIDTHS.length - 1)}
          >
            <Maximize aria-hidden />
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={!url}
          onClick={() => url && window.open(url, "_blank", "noopener")}
        >
          <Eye aria-hidden />
          {t("Yeni sekmede aç")}
        </Button>
        <Button asChild={!!url} variant="ghost" size="sm" disabled={!url}>
          {url ? (
            <a href={url} download={name}>
              <Download aria-hidden />
              {t("İndir")}
            </a>
          ) : (
            <span>{t("İndir")}</span>
          )}
        </Button>
      </div>
      <div className="lg:hidden">
        {fallback ?? (
          <p className="text-sm text-foreground-muted">
            {t("Telefonda sayfa burada gösterilemez. Yeni sekmede açın.")}
          </p>
        )}
      </div>
      <div className="rounded-2xl bg-surface-muted p-4 max-lg:hidden">
        {url ? (
          <iframe
            title={t("PDF önizlemesi")}
            src={`${url}#toolbar=0&navpanes=0&view=FitH`}
            className={cn("mx-auto block h-[75vh] min-h-[32rem] w-full", WIDTHS[width])}
          />
        ) : (
          <p role="status" className="py-16 text-center text-sm text-foreground-muted">
            {shown.id === id && shown.failed ? t("Dosya açılamadı") : t("PDF hazırlanıyor…")}
          </p>
        )}
      </div>
    </div>
  );
}
