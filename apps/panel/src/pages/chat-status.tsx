import { dateLocale, t } from "@motivera/ui/i18n";
import { cn } from "@motivera/ui";
import type { ReactNode } from "react";
import { useChat } from "../lib/chat";

export interface Status {
  away: boolean;
  label: string;
}

/** Leave wins over online: a panel left open does not mean the person is at work. */
export function statusOf(
  id: string,
  away: Map<string, string | null>,
  online: Set<string>,
): Status | null {
  if (away.has(id)) {
    const back = away.get(id);
    // A plain date: read and shown as UTC, so it is the same day everywhere.
    const day =
      back &&
      new Date(back).toLocaleDateString(dateLocale(), {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      });
    return { away: true, label: day ? t("İzinde · dönüş {date}", { date: day }) : t("İzinde") };
  }
  return online.has(id) ? { away: false, label: t("Çevrimiçi") } : null;
}

/** "Son görülme bugün 14:12", on this device's clock. */
export function lastSeenLabel(iso: string, now = new Date()) {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days <= 0) return t("Son görülme bugün {time}", { time });
  if (days === 1) return t("Son görülme dün {time}", { time });
  const date = at.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });
  return t("Son görülme {date} {time}", { date, time });
}
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function useStatus() {
  const { away, online } = useChat();
  return (id: string | undefined) => (id ? statusOf(id, away, online) : null);
}

/** An avatar with the person's dot on its corner. */
export function WithStatus({ id, children }: { id?: string; children: ReactNode }) {
  const status = useStatus()(id);
  if (!status) return <>{children}</>;
  return (
    <span className="relative inline-flex shrink-0">
      {children}
      <span
        className={cn(
          "absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-background",
          status.away ? "bg-warning" : "bg-success",
        )}
      >
        {!status.away && (
          <span
            aria-hidden
            className="absolute inset-0 animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden"
          />
        )}
        <span className="sr-only">{status.label}</span>
      </span>
    </span>
  );
}
