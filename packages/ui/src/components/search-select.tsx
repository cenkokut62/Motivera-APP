"use client";
import { t } from "../i18n";

import { fold } from "@motivera/shared";
import { Check, ChevronDown, Pencil, Search } from "../icons";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../lib";
import { controlClass } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export interface SearchOption {
  value: string;
  label: string;
  /** Shown muted at the end of the row and searched too (postal code, city, dial code). */
  detail?: string;
  icon?: ReactNode;
}

/** Rows drawn at once; the rest is found by typing. */
const SHOWN = 300;

/** Search box and list of a picker: arrow keys, Enter and Escape work from the box. */
export function SearchList({
  label,
  placeholder,
  options,
  value,
  onPick,
  custom,
  loading,
  failed,
  empty = t("Sonuç yok"),
  maxLength,
}: {
  label: string;
  placeholder: string;
  options: SearchOption[];
  value: string;
  onPick: (value: string) => void;
  /** The typed text itself may be chosen when no option has that name. */
  custom?: boolean;
  loading?: boolean;
  failed?: boolean;
  empty?: string;
  maxLength?: number;
}) {
  const id = useId();
  const [find, setFind] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const rows = useMemo(() => {
    const q = fold(find.trim());
    const hits: SearchOption[] = [];
    const rest: SearchOption[] = [];
    for (const o of options) {
      // The row that empties the field is not a search result: "be" + Enter must not clear it.
      if (q && !o.value) continue;
      const name = fold(o.label);
      if (!q || name.startsWith(q)) hits.push(o);
      else if (name.includes(q) || fold(o.detail ?? "").includes(q)) rest.push(o);
    }
    const found = [...hits, ...rest];
    const typed = find.trim();
    const own: SearchOption[] =
      custom && typed && !options.some((o) => fold(o.label) === q)
        ? [
            {
              value: typed,
              label: t('"{value}" olarak yaz', { value: typed }),
              icon: <Pencil className="size-4" />,
            },
          ]
        : [];
    const list = found.slice(0, SHOWN);
    // The chosen one stays in reach, or opening the list and pressing Enter would pick another.
    const chosen = !q && value ? found.findIndex((o) => o.value === value) : -1;
    if (chosen >= SHOWN) list.push(found[chosen]!);
    return { list: [...list, ...own], more: found.length - list.length };
  }, [options, find, custom, value]);

  // Opens on the chosen row; typing starts from the first hit again.
  useEffect(() => {
    const chosen = find ? -1 : rows.list.findIndex((o) => o.value === value);
    setActive(Math.max(0, chosen));
  }, [find, rows, value]);
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function onKeyDown(e: KeyboardEvent) {
    const last = rows.list.length - 1;
    const next = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      setActive(next);
    } else if (e.key === "Enter") {
      // Never submits the form behind the list.
      e.preventDefault();
      const row = rows.list[active];
      if (row) onPick(row.value);
    }
  }

  return (
    <>
      <div className="relative border-b border-border">
        <Search
          aria-hidden
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
        />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={rows.list[active] ? `${id}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label={`${label}: ara`}
          autoComplete="off"
          placeholder={placeholder}
          maxLength={maxLength}
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none placeholder:text-foreground-muted"
        />
      </div>
      <ul
        ref={listRef}
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        className="max-h-72 overflow-y-auto overscroll-contain p-1"
      >
        {rows.list.map((o, i) => (
          <li
            key={o.value}
            id={`${id}-${i}`}
            role="option"
            aria-selected={o.value === value}
            data-active={i === active}
            // Keeps the focus in the search box.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => i !== active && setActive(i)}
            onClick={() => onPick(o.value)}
            className="flex min-h-9 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-sm select-none data-[active=true]:bg-surface-muted"
          >
            {o.icon}
            <span className="min-w-0 flex-1">{o.label}</span>
            {o.detail && (
              <span className="shrink-0 text-xs text-foreground-muted tabular-nums">
                {o.detail}
              </span>
            )}
            {o.value === value && <Check className="size-4 shrink-0 text-primary" />}
          </li>
        ))}
      </ul>
      <p role="status" className="px-3.5 text-[0.8125rem] text-foreground-muted">
        {loading ? (
          <span className="block pb-3">{t("Liste yükleniyor…")}</span>
        ) : failed ? (
          <span className="block pb-3">
            {t("Liste alınamadı.")}
            {custom && ` ${t("Adı yazıp devam edebilirsiniz.")}`}
          </span>
        ) : rows.list.length === 0 ? (
          <span className="block pb-3">{empty}</span>
        ) : rows.more > 0 ? (
          <span className="block border-t border-border py-2">
            {t("{count} sonuç daha var, yazarak daraltın.", { count: rows.more })}
          </span>
        ) : null}
      </p>
    </>
  );
}

/**
 * Dropdown with a search box. A value the list does not have (typed by hand, imported, or from an older list)
 * is shown as it is.
 */
export function SearchSelect({
  value,
  onChange,
  options,
  label,
  placeholder = t("Seçin"),
  searchPlaceholder = t("Ara"),
  clearLabel,
  custom,
  loading,
  failed,
  empty,
  maxLength,
  onOpen,
  className,
  disabled,
  ...trigger
}: Omit<ComponentProps<"button">, "value" | "onChange" | "type"> & {
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  /** Names the list for screen readers. */
  label: string;
  searchPlaceholder?: string;
  placeholder?: string;
  /** First row that empties the field; without it a value stays required. */
  clearLabel?: string;
  custom?: boolean;
  loading?: boolean;
  failed?: boolean;
  empty?: string;
  maxLength?: number;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  const rows = useMemo(
    () => (clearLabel ? [{ value: "", label: clearLabel }, ...options] : options),
    [clearLabel, options],
  );
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) onOpen?.();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="listbox"
          disabled={disabled}
          className={cn(
            controlClass,
            "inline-flex h-10 items-center justify-between gap-2 px-3.5 text-left text-sm",
            className,
          )}
          {...trigger}
        >
          <span className="flex min-w-0 items-center gap-2">
            {chosen?.icon}
            <span className={cn("truncate", !value && "text-foreground-muted/70")}>
              {chosen?.label ?? (value || (clearLabel ?? placeholder))}
            </span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-foreground-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0">
        <SearchList
          label={label}
          placeholder={searchPlaceholder}
          options={rows}
          value={value}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
          custom={custom}
          loading={loading}
          failed={failed}
          empty={empty}
          maxLength={maxLength}
        />
      </PopoverContent>
    </Popover>
  );
}
