import { t } from "@motivera/ui/i18n";
import { Avatar, cn } from "@motivera/ui";
import { AtSign } from "lucide-react";
import { ALL, type Mentionable } from "./chat-mention";
import { WithStatus, useStatus } from "./chat-status";

export interface Offer extends Mentionable {
  detail: string | null;
  src?: string;
}

/** The people offered while "@" is typed; the writing box keeps the focus and the keys. */
export function MentionList({
  id,
  offers,
  index,
  onHover,
  onPick,
}: {
  id: string;
  offers: Offer[];
  index: number;
  onHover: (index: number) => void;
  onPick: (offer: Offer) => void;
}) {
  const status = useStatus();
  const away = (id: string) => (status(id)?.away ? status(id)!.label : null);
  return (
    <ul
      id={id}
      role="listbox"
      aria-label={t("Bahsedilecek kişi")}
      className="absolute bottom-full left-2 z-30 mb-1 max-h-64 w-[min(22rem,calc(100%-1rem))] overflow-y-auto rounded-card border border-border bg-background p-1 shadow-(--shadow-pop)"
    >
      {offers.map((o, i) => (
        <li
          key={o.id}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === index}
          ref={i === index ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(o)}
          onMouseEnter={() => onHover(i)}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-control px-2 py-1.5",
            i === index && "bg-accent-soft",
          )}
        >
          {o.id === ALL ? (
            <span className="grid size-8 place-items-center rounded-full bg-surface-muted">
              <AtSign aria-hidden className="size-4" />
            </span>
          ) : (
            <WithStatus id={o.id}>
              <Avatar name={o.name} id={o.id} size={32} src={o.src} />
            </WithStatus>
          )}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">{o.name}</span>
            {(o.id === ALL || away(o.id) || o.detail) && (
              <span className="truncate text-xs text-foreground-muted">
                {o.id === ALL ? t("Sohbetteki herkese bildirim gider") : (away(o.id) ?? o.detail)}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
