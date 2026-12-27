import { t } from "@motivera/ui/i18n";
import { Button } from "@motivera/ui";
import { ArrowLeft, ArrowRight } from "@motivera/ui/icons";

/** Previous / next over pages counted from 0; nothing for a single page. */
export function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  if (pages < 2) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-foreground-muted tabular-nums">
      <span>
        {page + 1} / {pages}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("Önceki sayfa")}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        <ArrowLeft aria-hidden />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("Sonraki sayfa")}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        <ArrowRight aria-hidden />
      </Button>
    </div>
  );
}
