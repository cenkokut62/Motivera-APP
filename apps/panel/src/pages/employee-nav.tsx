import { t } from "@motivera/ui/i18n";
import { Avatar, Input, TabsList, TabsTrigger, cn } from "@motivera/ui";
import { Search } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cardSections } from "./employee-sections";

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  error?: boolean;
  changed?: boolean;
  /** Basic facts still empty here. */
  missing?: number;
}

/** Something the search can find: a field, or a part of the card by another name. */
export interface Findable {
  label: string;
  tab: string;
  open: () => void;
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

/** The card's parts in one list, grouped, with a search for where a field lives. */
export function CardNav({
  items,
  findable,
  active,
  onOpen,
  id,
  name,
  photo,
}: {
  items: NavItem[];
  findable: Findable[];
  active: string;
  onOpen: (tab: string) => void;
  id: string;
  name: string;
  photo?: string;
}) {
  const sections = cardSections(items.map((x) => x.id));
  const item = (tab: string) => items.find((x) => x.id === tab)!;
  const [query, setQuery] = useState("");
  const fold = (text: string) => text.toLocaleLowerCase("tr-TR");
  const found = query.trim()
    ? findable.filter((x) => fold(x.label).includes(fold(query.trim()))).slice(0, 6)
    : [];
  const go = (x: Findable) => {
    setQuery("");
    x.open();
  };
  // On a phone the parts are one scrolling row: the open one must be in sight.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[data-state="active"]');
    if (on) row.current!.scrollTo({ left: on.offsetLeft - 16 });
  }, [active]);

  return (
    <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:pr-4">
      <div className="flex items-center gap-2 max-lg:hidden">
        <Avatar name={name} id={id} size={28} src={photo} />
        <span className="truncate text-sm font-semibold">{name}</span>
      </div>
      <div className="relative">
        <Search
          aria-hidden
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
        />
        <Input
          type="search"
          className="pl-9"
          aria-label={t("Kartta alan ara")}
          placeholder={t("Alan ara: IBAN, adres…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // The card is one form: Enter here must not save it.
            e.preventDefault();
            if (found[0]) go(found[0]);
          }}
        />
      </div>
      {query.trim() && (
        <ul aria-live="polite" className="flex flex-col gap-0.5 border-b border-border pb-2">
          {found.map((x) => (
            <li key={`${x.tab}/${x.label}`}>
              <button
                type="button"
                onClick={() => go(x)}
                className="flex w-full items-baseline justify-between gap-2 rounded-control px-3 py-1.5 text-left text-sm hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{x.label}</span>
                <span className="text-xs text-foreground-muted">{item(x.tab).label}</span>
              </button>
            </li>
          ))}
          {!found.length && (
            <li className="px-3 py-1.5 text-sm text-foreground-muted">{t("Sonuç yok")}</li>
          )}
        </ul>
      )}
      <nav
        ref={row}
        aria-label={t("Kart bölümleri")}
        className="relative flex gap-1 [scrollbar-width:none] max-lg:overflow-x-auto lg:flex-col lg:gap-4"
      >
        {sections.map((s) => (
          <div key={s.id} className="flex gap-1 lg:flex-col">
            {s.id !== "ozet" && (
              <p
                aria-hidden
                className="px-3 font-heading text-[0.8125rem] font-semibold max-lg:hidden"
              >
                {s.label}
              </p>
            )}
            <TabsList
              aria-label={s.label}
              className="w-auto overflow-visible rounded-none border-0 bg-transparent p-0 lg:w-full lg:flex-col lg:gap-0.5"
            >
              {s.tabs.map((tab) => {
                const x = item(tab);
                return (
                  <TabsTrigger
                    key={x.id}
                    value={x.id}
                    icon={x.icon}
                    marker={
                      <span className="ml-auto flex items-center gap-1.5">
                        {!!x.missing && (
                          <span className="rounded-full bg-warning/15 px-1.5 text-xs font-semibold text-warning group-data-[state=active]:bg-on-primary/20 group-data-[state=active]:text-on-primary">
                            {x.missing}
                            <span className="sr-only"> {t("eksik bilgi")}</span>
                          </span>
                        )}
                        <Dot item={x} />
                      </span>
                    }
                    onClick={() => onOpen(x.id)}
                    className="group lg:w-full lg:justify-start data-[state=active]:bg-primary data-[state=active]:text-on-primary data-[state=active]:shadow-none"
                  >
                    {x.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
        ))}
      </nav>
    </div>
  );
}
