import { Button, cn } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { ArrowLeft, Pin } from "lucide-react";
import type { ReactNode } from "react";
import { AnnouncementIcon } from "./announcement-icon";

/** A titled stretch of a page: a rule above, no card. */
export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Bar({ value, total }: { value: number; total: number }) {
  return (
    <div
      role="img"
      aria-label={`${value} / ${total}`}
      className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
    >
      <div
        className="h-full rounded-full bg-primary"
        style={{ width: `${total ? Math.min(100, (value / total) * 100) : 0}%` }}
      />
    </div>
  );
}

/** List beside detail; on a narrow screen one at a time. */
export function Split({
  list,
  detail,
  open,
  onBack,
}: {
  list: ReactNode;
  detail: ReactNode;
  open: boolean;
  onBack: () => void;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div
        className={cn("min-w-0 lg:border-r lg:border-border lg:pr-6", open && "hidden lg:block")}
      >
        {list}
      </div>
      <div className={cn("flex min-w-0 flex-col gap-5", !open && "hidden lg:flex")}>
        <Button variant="ghost" size="sm" className="self-start lg:hidden" onClick={onBack}>
          <ArrowLeft />
          {t("Listeye dön")}
        </Button>
        {detail}
      </div>
    </div>
  );
}

export function Row({
  id,
  kind,
  title,
  date,
  pinned,
  unread,
  active,
  onClick,
  children,
}: {
  id: string;
  kind: string;
  title: string;
  date: string;
  pinned: boolean;
  unread?: boolean;
  active: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <li data-record={id}>
      <button
        type="button"
        onClick={onClick}
        aria-current={active}
        className={cn(
          "flex w-full gap-3 border-l-2 py-3 pr-2 pl-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          active ? "border-primary" : "border-transparent hover:bg-surface-muted",
        )}
      >
        <AnnouncementIcon kind={kind} className="size-9" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn("text-sm break-words", unread && "font-semibold")}>{title}</span>
          <span className="flex items-center gap-2 text-xs text-foreground-muted">
            {pinned && <Pin aria-label={t("Sabitlendi")} className="size-3.5" />}
            {date}
          </span>
          {children}
        </span>
        {unread && (
          <span
            role="img"
            aria-label={t("Okunmadı")}
            className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
          />
        )}
      </button>
    </li>
  );
}
