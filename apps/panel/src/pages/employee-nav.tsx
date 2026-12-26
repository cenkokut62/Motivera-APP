import { t } from "@motivera/ui/i18n";
import { Avatar, TabsList, TabsTrigger, cn } from "@motivera/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cardSections } from "./employee-sections";

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  error?: boolean;
  changed?: boolean;
}

/** Small status dot; the words are for screen readers. */
function Dot({ item }: { item: Pick<NavItem, "error" | "changed"> }) {
  if (!item.error && !item.changed) return null;
  return (
    <span className={cn("size-2 rounded-full", item.error ? "bg-danger" : "bg-primary")}>
      <span className="sr-only">
        {item.error ? t("hatalı alan var") : t("kaydedilmemiş değişiklik var")}
      </span>
    </span>
  );
}

/** The card's two-level navigation. It stays at the top, with the person's name once the header is gone. */
export function CardNav({
  items,
  active,
  onOpen,
  id,
  name,
  photo,
}: {
  items: NavItem[];
  active: string;
  onOpen: (tab: string) => void;
  id: string;
  name: string;
  photo?: string;
}) {
  const mark = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) =>
      setStuck(!e!.isIntersecting && e!.boundingClientRect.top < window.innerHeight / 2),
    );
    seen.observe(mark.current!);
    return () => seen.disconnect();
  }, []);

  const sections = cardSections(items.map((x) => x.id));
  const current = sections.find((s) => s.tabs.includes(active)) ?? sections[0]!;
  const item = (tab: string) => items.find((x) => x.id === tab)!;
  /** Chosen from far down: the new panel starts at its top. */
  const open = (tab: string) => {
    if (stuck) mark.current?.scrollIntoView({ block: "start" });
    onOpen(tab);
  };
  // On a phone the sections are one scrolling row: the open one must be in sight.
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>("[aria-current]");
    if (on) row.current!.scrollTo({ left: on.offsetLeft - 16 });
  }, [current.id]);

  return (
    <>
      <div ref={mark} aria-hidden className="-mb-4 h-px scroll-mt-14 md:scroll-mt-0" />
      <div
        className={cn(
          "sticky top-14 z-20 flex flex-col gap-1.5 rounded-shell border p-1.5 transition-[background-color,box-shadow] duration-(--duration-panel) md:top-2",
          stuck
            ? "border-border bg-background/95 shadow-(--shadow-pop) backdrop-blur"
            : "border-border bg-card",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <nav
            ref={row}
            aria-label={t("Kart bölümleri")}
            className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]"
          >
            {sections.map((s) => {
              const inside = s.tabs.map(item);
              const on = s.id === current.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={on ? "true" : undefined}
                  onClick={() => !on && open(s.tabs[0]!)}
                  className={cn(
                    "flex h-10 shrink-0 items-center gap-2 rounded-card px-4 text-sm font-medium whitespace-nowrap transition-colors duration-(--duration-micro)",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    on ? "bg-ink text-on-ink" : "text-foreground-muted hover:text-foreground",
                  )}
                >
                  {s.label}
                  <Dot
                    item={{
                      error: inside.some((x) => x.error),
                      changed: inside.some((x) => x.changed),
                    }}
                  />
                </button>
              );
            })}
          </nav>
          {stuck && (
            <p className="hidden shrink-0 items-center gap-2 pr-2 text-sm font-semibold lg:flex">
              <Avatar name={name} id={id} size={28} src={photo} />
              <span className="max-w-48 truncate">{name}</span>
            </p>
          )}
        </div>
        {/* Kept for a single tab too: it names the panel below. */}
        <TabsList
          aria-label={`${current.label}: sekmeler`}
          className={cn(
            "rounded-none border-0 border-t border-border bg-transparent px-0 pt-1.5 pb-0",
            current.tabs.length < 2 && "hidden",
          )}
        >
          {current.tabs.map((tab) => {
            const x = item(tab);
            return (
              <TabsTrigger
                key={x.id}
                value={x.id}
                icon={x.icon}
                marker={<Dot item={x} />}
                onClick={() => stuck && mark.current?.scrollIntoView({ block: "start" })}
              >
                {x.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
    </>
  );
}
