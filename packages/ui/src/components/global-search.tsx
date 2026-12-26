"use client";
import { t } from "../i18n";

import { type SearchItem, searchItems } from "@motivera/shared";
import { CornerDownLeft } from "lucide-react";
import { LoaderCircle, Search } from "../icons";
import { Dialog as D } from "radix-ui";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "../lib";
import { Kbd } from "./badge";
import { Button } from "./button";

export interface GlobalSearchItem extends SearchItem {
  icon: ReactNode;
  /** The icon is a person's picture: shown as it is, without the tile around it. */
  avatar?: boolean;
  to: string;
}

interface Props {
  items: GlobalSearchItem[];
  /** Shown before anything is typed. */
  suggestions: GlobalSearchItem[];
  placeholder: string;
  loading: boolean;
  /** Some records could not be loaded; the rest is still searched. */
  failed: boolean;
  /** The person opened the search: load the records now. */
  onOpen: () => void;
  onPick: (to: string) => void;
}

/** Search in the top bar (⌘K): results appear while typing. On phones a button opens it over the page. */
export function GlobalSearch(props: Props) {
  const [sheet, setSheet] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey)
        return;
      // An open dialog keeps the focus.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      if (field.current?.offsetParent) field.current.focus();
      else setSheet(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <div className="hidden w-full max-w-md md:block">
        <SearchBox {...props} inputRef={field} />
      </div>
      <D.Root open={sheet} onOpenChange={setSheet}>
        <D.Trigger asChild>
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("Ara")}
            className="rounded-full md:hidden"
          >
            <Search />
          </Button>
        </D.Trigger>
        <D.Portal>
          <D.Overlay className="mv-fade fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
          <D.Content
            aria-describedby={undefined}
            className="fixed inset-x-3 top-3 z-50 outline-none"
          >
            <D.Title className="sr-only">{t("Ara")}</D.Title>
            <SearchBox
              {...props}
              autoFocus
              onPick={(to) => {
                setSheet(false);
                props.onPick(to);
              }}
            />
          </D.Content>
        </D.Portal>
      </D.Root>
    </>
  );
}

function SearchBox({
  items,
  suggestions,
  placeholder,
  loading,
  failed,
  onOpen,
  onPick,
  inputRef,
  autoFocus,
}: Props & { inputRef?: React.RefObject<HTMLInputElement | null>; autoFocus?: boolean }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const typed = query.trim() !== "";
  const results = useMemo(
    () => (typed ? searchItems(items, query) : suggestions),
    [items, suggestions, query, typed],
  );
  // The list changes under the selection while typing or loading.
  const current = Math.min(at, results.length - 1);
  const optionId = (i: number) => `${id}-o${i}`;

  useEffect(() => {
    if (open)
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current, open]);

  function show() {
    if (!open) onOpen();
    setOpen(true);
  }
  function pick(item: GlobalSearchItem | undefined, input: HTMLInputElement | null) {
    if (!item) return;
    setOpen(false);
    setQuery("");
    setAt(0);
    input?.blur();
    onPick(item.to);
  }

  const groups: { name: string; from: number; items: GlobalSearchItem[] }[] = [];
  results.forEach((item, i) => {
    const last = groups.at(-1);
    if (last?.name === item.group) last.items.push(item);
    else groups.push({ name: item.group, from: i, items: [item] });
  });

  return (
    <div
      className="relative"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2 text-foreground-muted"
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={placeholder}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && results.length ? optionId(current) : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={query}
        onFocus={show}
        onClick={show}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
          show();
        }}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (step && results.length) {
            e.preventDefault();
            show();
            setAt((current + step + results.length) % results.length);
          } else if (e.key === "Enter" && open && !e.nativeEvent.isComposing) {
            e.preventDefault();
            pick(results[current], e.currentTarget);
          } else if (e.key === "Escape" && open && (typed || !autoFocus)) {
            // First the text, then the list; in the phone dialog the last Escape closes the dialog.
            e.preventDefault();
            e.stopPropagation();
            if (typed) setQuery("");
            else {
              setOpen(false);
              e.currentTarget.blur();
            }
          }
        }}
        className={cn(
          "h-10 w-full rounded-control pr-14 pl-10.5 text-sm text-foreground ring-1 ring-border ring-inset placeholder:text-foreground-muted",
          "transition-[background-color,box-shadow] duration-(--duration-micro) focus-visible:outline-none",
          open
            ? "bg-background shadow-(--shadow-control) ring-foreground/25"
            : "bg-surface-muted hover:ring-border-strong/40",
        )}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-foreground-muted"
      >
        {open && loading ? (
          <LoaderCircle className="size-4 motion-safe:animate-spin" />
        ) : (
          <span className="hidden md:inline">
            <Kbd>⌘K</Kbd>
          </span>
        )}
      </span>
      {open && (
        <div
          data-mounted="true"
          // Keeps the focus in the field, so a click on the list does not close it first.
          onMouseDown={(e) => e.preventDefault()}
          className="mv-pop absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-card border border-border bg-background shadow-(--shadow-pop) md:-inset-x-8 lg:inset-x-0"
        >
          <div
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-label={t("Sonuçlar")}
            className="max-h-[min(28rem,70dvh)] overflow-y-auto p-1.5 [scrollbar-width:thin]"
          >
            {groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name}>
                <p aria-hidden className="px-2.5 pt-2 pb-1 text-xs text-foreground-muted">
                  {g.name}
                </p>
                {g.items.map((item, i) => {
                  const n = g.from + i;
                  const on = n === current;
                  return (
                    <div
                      key={item.key}
                      id={optionId(n)}
                      role="option"
                      aria-selected={on}
                      onMouseMove={() => at !== n && setAt(n)}
                      onClick={() => pick(item, inputRef?.current ?? null)}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-3 rounded-[0.625rem] px-2.5 py-1.5 text-sm",
                        on && "bg-surface-muted",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "grid size-8 shrink-0 place-items-center",
                          !item.avatar &&
                            "rounded-[0.5rem] bg-background text-foreground ring-1 ring-border [&>svg]:size-[1.125rem]",
                        )}
                      >
                        {item.icon}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col leading-snug">
                        <span className="truncate font-medium">{item.label}</span>
                        {item.detail && (
                          <span className="truncate text-xs text-foreground-muted">
                            {item.detail}
                          </span>
                        )}
                      </span>
                      {on && (
                        <CornerDownLeft
                          aria-hidden
                          className="size-4 shrink-0 text-foreground-muted"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p
            role="status"
            className={cn(
              "px-4 text-sm text-foreground-muted",
              failed || (typed && results.length === 0) ? "pt-1 pb-4" : "sr-only",
            )}
          >
            {failed
              ? t("Kayıtların bir kısmı yüklenemedi, sonuçlar eksik olabilir.")
              : !typed
                ? ""
                : results.length
                  ? t("{count} sonuç", { count: results.length })
                  : loading
                    ? t("Kayıtlar yükleniyor…")
                    : t("Sonuç bulunamadı. Farklı bir kelime deneyin.")}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Loads the records when the search opens, again after a minute. `load` starts every list and must be stable.
 * A list that fails does not hide the others. A record in two lists appears once, as the later list has it.
 */
export function useSearchRecords(load: () => Promise<GlobalSearchItem[]>[]) {
  const [records, setRecords] = useState<GlobalSearchItem[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const last = useRef({ load, at: 0 });
  const onOpen = () => {
    if (last.current.load === load && Date.now() - last.current.at < 60_000) return;
    const run = { load, at: Date.now() };
    last.current = run;
    setState("loading");
    void Promise.allSettled(load()).then((lists) => {
      if (last.current !== run) return;
      const found = lists.flatMap((l) => (l.status === "fulfilled" ? l.value : []));
      setRecords([...new Map(found.map((i) => [i.key, i])).values()]);
      const failed = lists.some((l) => l.status === "rejected");
      if (failed) run.at = 0;
      setState(failed ? "failed" : "idle");
    });
  };
  return { records, loading: state === "loading", failed: state === "failed", onOpen };
}
