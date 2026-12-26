"use client";

import { AnimateIcon } from "@animate-ui/react/icons";
import type { ReactNode } from "react";
import { Badge } from "./components/badge";
import { type AnimatedIcon, IconTile, type IconTone } from "./components/overview";
import { ArrowUp, CirclePlus, Info, Settings } from "./icons";

/** Announcements of Motivera to firms (private.system_announcements): HQ writes them, the panel shows them. */
export type NewsKind = "feature" | "improvement" | "maintenance" | "notice";

export const NEWS_KINDS: Record<
  NewsKind,
  { label: string; detail: string; icon: AnimatedIcon; tone: IconTone }
> = {
  feature: {
    label: "Yeni özellik",
    detail: "Panelde ilk kez açılan bir özellik",
    icon: CirclePlus,
    tone: "accent",
  },
  improvement: {
    label: "İyileştirme",
    detail: "Var olan bir ekran ya da işlem değişti",
    icon: ArrowUp,
    tone: "success",
  },
  maintenance: {
    label: "Bakım",
    detail: "Çalışma ya da kısa kesinti",
    icon: Settings,
    tone: "warning",
  },
  notice: {
    label: "Bilgi",
    detail: "Diğer konular",
    icon: Info,
    tone: "neutral",
  },
};

export interface News {
  kind: NewsKind;
  title: string;
  body: string;
}

const dayFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });

/** One announcement in the "Yenilikler" list. */
export function NewsItem({ news, at, fresh }: { news: News; at: string; fresh?: boolean }) {
  const kind = NEWS_KINDS[news.kind];
  return (
    <AnimateIcon animateOnHover asChild>
      <article className="flex gap-3 px-4 py-4">
        <IconTile icon={kind.icon} tone={kind.tone} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-foreground-muted">
            {kind.label}, {dayFmt.format(new Date(at))}
            {fresh && <Badge tone="accent">Yeni</Badge>}
          </p>
          <h3 className="font-heading text-[0.9375rem] leading-snug font-semibold [overflow-wrap:anywhere]">
            {news.title}
          </h3>
          <p className="text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere] text-foreground-muted">
            {news.body}
          </p>
        </div>
      </article>
    </AnimateIcon>
  );
}

/** An important announcement above every page of the panel. */
export function NewsStrip({ news, actions }: { news: News; actions: ReactNode }) {
  const kind = NEWS_KINDS[news.kind];
  return (
    <section
      aria-label={`${kind.label}: ${news.title}`}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-border bg-card px-3 py-1"
    >
      <IconTile icon={kind.icon} tone={kind.tone} />
      <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-baseline gap-x-2 md:flex-nowrap">
        <p className="font-heading text-[0.8125rem] leading-snug font-semibold [overflow-wrap:anywhere] md:shrink-0">
          {news.title}
        </p>
        <p className="line-clamp-1 text-[0.8125rem] leading-snug [overflow-wrap:anywhere] text-foreground-muted">
          {news.body}
        </p>
      </div>
      <div className="flex items-center gap-2">{actions}</div>
    </section>
  );
}
