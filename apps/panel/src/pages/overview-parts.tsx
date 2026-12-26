import type { AnimatedIcon } from "@motivera/ui";
import { cn } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { ArrowRight } from "@motivera/ui/icons";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

/** A part of the start page: no card, a rule above, an icon title and the way to the whole list. */
export function Part({
  title,
  icon: Icon,
  to,
  link,
  children,
}: {
  title: string;
  icon: AnimatedIcon;
  to?: string;
  link?: string;
  children: ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
      className="flex min-w-0 flex-col gap-6 border-t border-border pt-7"
    >
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
          <Icon aria-hidden className="size-[1.125rem] shrink-0 text-foreground-muted" />
          {title}
        </h2>
        {to && (
          <Link to={to} className="group flex items-center gap-1 text-sm font-medium text-primary">
            {link ?? t("Tümünü gör")}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
      {children}
    </motion.section>
  );
}

/**
 * Parts side by side with a rule between them. With `wide` the first of two takes two thirds. Only what is
 * given is laid out, so a person who may see less gets no holes.
 */
export function Columns({ parts, wide }: { parts: ReactNode[]; wide?: boolean }) {
  const shown = parts.filter(Boolean);
  if (!shown.length) return null;
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-y-12",
        "xl:[&>*+*]:border-l xl:[&>*+*]:pl-8 xl:[&>*:not(:last-child)]:pr-8",
        shown.length === 3 && "xl:grid-cols-3",
        shown.length === 2 &&
          (wide ? "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "xl:grid-cols-2"),
      )}
    >
      {shown}
    </div>
  );
}
