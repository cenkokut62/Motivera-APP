import { t } from "@motivera/ui/i18n";
import { cn } from "@motivera/ui";
import {
  ChartColumn,
  CircleCheck,
  FileText,
  ClipboardList,
  Megaphone,
  MessageSquareMore,
} from "@motivera/ui/icons";

export type CommandName = "request" | "document" | "announcement" | "poll" | "task" | "reply";

const all = () => [
  {
    name: "request" as const,
    Icon: ClipboardList,
    label: t("Talep paylaş"),
    hint: t("Bekleyen ya da sizin talepleriniz"),
  },
  {
    name: "document" as const,
    feature: "documents",
    Icon: FileText,
    label: t("Evrak paylaş"),
    hint: t("Okuma onayıyla birlikte"),
  },
  {
    name: "announcement" as const,
    feature: "announcements",
    Icon: Megaphone,
    label: t("Duyuru paylaş"),
    hint: t("Yayındaki duyurular"),
  },
  {
    name: "poll" as const,
    Icon: ChartColumn,
    label: t("Anket başlat"),
    hint: t("Sohbet içinde oylama"),
  },
  {
    name: "task" as const,
    Icon: CircleCheck,
    label: t("Görev ver"),
    hint: t("Kişi ve son tarih seçin"),
  },
  {
    name: "reply" as const,
    Icon: MessageSquareMore,
    label: t("Hazır yanıt"),
    hint: t("Sık yazdığınız metinler"),
  },
];

/** The commands a text asks for: it starts with "/" and the rest is part of a command's name. */
export function matchCommands(text: string, features: ReadonlySet<string>) {
  if (!text.startsWith("/") || text.includes("\n")) return [];
  const query = text.slice(1).toLocaleLowerCase();
  return all().filter(
    (c) =>
      (!("feature" in c) || features.has(c.feature!)) &&
      c.label.toLocaleLowerCase().includes(query),
  );
}

export function CommandList({
  id,
  commands,
  active,
  onPick,
}: {
  id: string;
  commands: ReturnType<typeof matchCommands>;
  active: number;
  onPick: (name: CommandName) => void;
}) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label={t("Komutlar")}
      className="absolute inset-x-3 bottom-full mb-1 grid gap-1 rounded-card border border-border bg-background p-1.5 shadow-(--shadow-pop) sm:inset-x-5 sm:grid-cols-2"
    >
      {commands.map(({ name, Icon, label, hint }, i) => (
        <li key={name} id={`${id}-${i}`} role="option" aria-selected={i === active}>
          <button
            type="button"
            tabIndex={-1}
            // The writing box keeps the focus.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(name)}
            className={cn(
              "flex w-full items-center gap-3 rounded-control px-3 py-2 text-left hover:bg-surface-muted",
              i === active && "bg-surface-muted",
            )}
          >
            <Icon aria-hidden className="size-4 shrink-0 text-primary" />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-foreground-muted">{hint}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
