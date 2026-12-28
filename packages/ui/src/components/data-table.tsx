"use client";
import { msg, rich, t } from "../i18n";

import {
  type CellData,
  type Column,
  type ColumnDef,
  type Row,
  type RowData,
  columnFilteringFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { AnimateIcon } from "@animate-ui/react/icons";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { Root as Pagination } from "@animate-ui/react/primitives/pagination";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronUpDown as ChevronsUpDown,
  CirclePlus as PlusCircle,
  ListFilter,
  Search,
  SlidersHorizontal as Columns3,
  X,
} from "../icons";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../lib";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { EmptyState, type IllustrationName } from "./empty-state";
import { Input } from "./input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./menu";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

// Client-side processing: panel lists are tenant-sized (hundreds of rows).
// shortcut: everything loads at once; switch to manual* modes + server paging past ~5k rows.
export const dataTableFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text, datetime: sortFn_datetime },
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  columnVisibilityFeature,
});

export type DataTableFeatures = typeof dataTableFeatures;
export type DataTableColumn<T extends RowData> = ColumnDef<DataTableFeatures, T, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const columnHelper = <T extends RowData>() => createColumnHelper<DataTableFeatures, T>();

/** Column filter for faceted filters: matches when the cell value (or any item of an array) is selected. */
export function facetFilter<T extends RowData>(
  row: Row<DataTableFeatures, T>,
  columnId: string,
  selected: unknown,
) {
  if (!Array.isArray(selected) || selected.length === 0) return true;
  const value = row.getValue<CellData>(columnId);
  const values = Array.isArray(value) ? value : [value];
  return selected.some((s) => values.includes(s));
}

/** Column filter for text: the cell contains the typed text (Turkish case rules). */
export function textFilter<T extends RowData>(
  row: Row<DataTableFeatures, T>,
  columnId: string,
  query: unknown,
) {
  if (typeof query !== "string" || !query.trim()) return true;
  return norm(String(row.getValue<CellData>(columnId) ?? "")).includes(norm(query.trim()));
}

/** Column filter for dates (ISO strings) and numbers: [from, to], either end may be empty. */
export function rangeFilter<T extends RowData>(
  row: Row<DataTableFeatures, T>,
  columnId: string,
  range: unknown,
) {
  if (!Array.isArray(range)) return true;
  const [lo, hi] = range as [string | undefined, string | undefined];
  if (!lo && !hi) return true;
  const v = row.getValue<CellData>(columnId);
  if (v == null || v === "") return false;
  const less = (a: unknown, b: unknown) =>
    typeof v === "number" ? Number(a) < Number(b) : String(a) < String(b);
  return !(lo && less(v, lo)) && !(hi && less(hi, v));
}

export interface FacetOption {
  value: string;
  label: string;
}

export type FilterType = "select" | "text" | "date" | "number";

export interface DataTableFilter {
  /** Column id; its def uses the matching filterFn (facetFilter, textFilter or rangeFilter). */
  column: string;
  title: string;
  /** Default select, which needs options. */
  type?: FilterType;
  options?: FacetOption[];
}

/** Column choice and sort saved in the browser; ids no longer in the table are dropped. */
export function readTableState(raw: string | null, ids: readonly string[]) {
  const known = new Set(ids);
  try {
    const v = JSON.parse(raw ?? "") as { visibility?: unknown; sorting?: unknown };
    const visibility = Object.fromEntries(
      Object.entries(v.visibility && typeof v.visibility === "object" ? v.visibility : {}).filter(
        ([id, on]) => known.has(id) && typeof on === "boolean",
      ),
    ) as Record<string, boolean>;
    const sorting = (Array.isArray(v.sorting) ? v.sorting : [])
      .filter(
        (x): x is { id: string; desc: boolean } =>
          x && known.has(x.id) && typeof x.desc === "boolean",
      )
      .map(({ id, desc }) => ({ id, desc }));
    return { visibility, sorting };
  } catch {
    return { visibility: {}, sorting: [] };
  }
}

const columnId = (c: object) =>
  ("id" in c && typeof c.id === "string" ? c.id : undefined) ??
  ("accessorKey" in c ? String(c.accessorKey) : "");

const PAGE_SIZES = [10, 20, 50, 100];
const NONE: ReadonlySet<string> = new Set();
const HEAD =
  "h-[3.125rem] pt-1.5 text-[0.8125rem] font-medium whitespace-nowrap text-foreground-muted [&>span]:flex [&>span]:h-11 [&>span]:items-center [&>span]:bg-surface-muted [&>span]:px-4 first:[&>span]:rounded-l-control last:[&>span]:rounded-r-control";
/** 1 2 3 … 9: first, last and the neighbours of the current page. */
export function pageList(current: number, count: number): (number | "gap")[] {
  const near = [0, current - 1, current, current + 1, count - 1];
  const shown = [...new Set(near.filter((p) => p >= 0 && p < count))];
  return shown.flatMap((p, i) => {
    const before = shown[i - 1];
    if (before === undefined || p - before === 1) return [p];
    return p - before === 2 ? [p - 1, p] : ["gap" as const, p];
  });
}
/** Lower case with Turkish rules, then without its letters' marks: "koc" finds "Koç", "sahin" finds "Şahin". */
export const norm = (s: string) =>
  s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");
const countFmt = new Intl.NumberFormat("tr-TR");

export function DataTable<T extends RowData>({
  data,
  columns,
  getRowId,
  loading,
  search,
  filters = [],
  columnFilters = [],
  hiddenColumns = [],
  storageKey,
  initialSort,
  pageSize = 20,
  toolbar,
  below,
  initialFilters,
  onFiltersChange,
  empty,
  caption,
  title,
  note,
  rowClassName,
  onRowClick,
  selection,
  live = false,
  fitViewport = false,
  flush = false,
  resizable = false,
}: {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  /** Text box over the rows: placeholder and the text each row is searched by. */
  search?: { placeholder: string; text: (row: T) => string };
  /** Facet buttons on the toolbar. */
  filters?: DataTableFilter[];
  /** Filters in the column headers, one per column. */
  columnFilters?: DataTableFilter[];
  /** Columns hidden until the user picks them. */
  hiddenColumns?: string[];
  /** localStorage key for the user's column choice and sort (per tenant and user). */
  storageKey?: string;
  initialSort?: { id: string; desc?: boolean };
  pageSize?: number;
  /** Extra controls on the right of the toolbar (export, view switch); a function gets the rows left by search and filters, sorted, and the shown columns and sort. */
  toolbar?:
    | ReactNode
    | ((
        rows: T[],
        view: { columns: string[]; sorting: { id: string; desc: boolean }[] },
      ) => ReactNode);
  /** Between the toolbar and the rows, such as an open filter area. */
  below?: ReactNode;
  /** Search text and column filters to start with, e.g. from the address. */
  initialFilters?: { query: string; columns: { id: string; value: unknown }[] };
  /** Told about every change of them; keep it stable (useCallback). */
  onFiltersChange?: (filters: { query: string; columns: { id: string; value: unknown }[] }) => void;
  /** What the table holds and the next step when there are no rows at all (MASTER §8). */
  empty: {
    title: string;
    description?: ReactNode;
    illustration?: IllustrationName;
    action?: ReactNode;
  };
  /** Heading in the frame, for a table that shares the page. */
  title?: string;
  note?: ReactNode;
  /** Accessible name of the table. */
  caption: string;
  rowClassName?: (row: T) => string | undefined;
  /** Mouse shortcut for the link in the row; that link stays the way in for keyboard and screen reader. */
  onRowClick?: (row: T, event: MouseEvent) => void;
  /** A checkbox per row and a bar for the chosen ones; rows hidden by search and filters are left out. */
  selection?: {
    /** Name of the row for the screen reader. */
    label: (row: T) => string;
    canSelect?: (row: T) => boolean;
    bar: (rows: T[], clear: () => void) => ReactNode;
  };
  /** The data reloads by itself while the page is open: the page number stays. */
  live?: boolean;
  /** Keep the page from scrolling: rows scroll inside the table under a sticky header. */
  fitViewport?: boolean;
  /** No frame around it: the table sits on the page. */
  flush?: boolean;
  /** Column widths by dragging the header's edge (or its arrow keys); kept with the column choice. */
  resizable?: boolean;
}) {
  const [query, setQuery] = useState(initialFilters?.query ?? "");
  const rows = useMemo(() => {
    const q = norm(query.trim());
    return q && search ? data.filter((r) => norm(search.text(r)).includes(q)) : data;
  }, [data, query, search]);

  const [saved] = useState(() =>
    readTableState(storageKey ? safeRead(storageKey) : null, columns.map(columnId)),
  );
  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId,
    initialState: {
      pagination: { pageIndex: 0, pageSize },
      columnFilters: initialFilters?.columns ?? [],
      sorting: saved.sorting.length
        ? saved.sorting
        : initialSort
          ? [{ id: initialSort.id, desc: initialSort.desc ?? false }]
          : [],
      columnVisibility: {
        ...Object.fromEntries(hiddenColumns.map((id) => [id, false])),
        ...saved.visibility,
      },
    },
    enableSortingRemoval: false,
    autoResetPageIndex: !live,
  });

  const { columnVisibility, sorting } = table.state;
  const [widths, setWidths] = useState<Record<string, number>>(() =>
    resizable && storageKey ? readWidths(safeRead(`${storageKey}:widths`)) : {},
  );
  const resize = (id: string, width: number) =>
    setWidths((all) => {
      const next = { ...all, [id]: Math.round(Math.max(96, Math.min(640, width))) };
      try {
        if (storageKey) localStorage.setItem(`${storageKey}:widths`, JSON.stringify(next));
      } catch {
        // as above: the width lasts until reload
      }
      return next;
    });
  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ visibility: columnVisibility, sorting }));
    } catch {
      // private mode or full storage: the choice lasts until reload
    }
  }, [storageKey, columnVisibility, sorting]);
  const activeFilters = table.state.columnFilters;
  useEffect(() => {
    onFiltersChange?.({ query, columns: activeFilters });
  }, [onFiltersChange, query, activeFilters]);
  const headerFilter = new Map(columnFilters.map((f) => [f.column, f]));

  const filtered = table.getFilteredRowModel().rows.length;
  const filtering = query.trim() !== "" || table.state.columnFilters.length > 0;
  const { pageIndex, pageSize: size } = table.state.pagination;
  // A live table goes back to page one only when the person changes what it shows.
  useEffect(() => {
    if (live) table.setPageIndex(0);
  }, [live, caption, query, activeFilters, sorting]);
  const lastPage = Math.max(0, table.getPageCount() - 1);
  useEffect(() => {
    if (live && pageIndex > lastPage) table.setPageIndex(lastPage);
  }, [live, pageIndex, lastPage]);

  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE);
  const selectable = selection
    ? table.getSortedRowModel().rows.filter((r) => selection.canSelect?.(r.original) ?? true)
    : [];
  const chosen = selectable.filter((r) => picked.has(r.id));
  const pick = (ids: string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(before);
      for (const id of ids)
        if (on) next.add(id);
        else next.delete(id);
      return next;
    });
  const from = filtered === 0 ? 0 : pageIndex * size + 1;
  const to = Math.min(filtered, (pageIndex + 1) * size);
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide());
  const visibleCount = table.getVisibleLeafColumns().length + (selection ? 1 : 0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [maxBody, setMaxBody] = useState<number>();
  useLayoutEffect(() => {
    if (!fitViewport) return;
    const fit = () => {
      const el = bodyRef.current;
      if (!el || window.innerWidth < 1024) return setMaxBody(undefined);
      const main = el.closest("main");
      const page = el.closest("[data-page]");
      const box = el.getBoundingClientRect();
      const top = box.top + window.scrollY + (main?.scrollTop ?? 0);
      const bottom = main?.getBoundingClientRect().bottom ?? window.innerHeight;
      // Below the rows: the pager and the page's bottom padding.
      const below =
        el.parentElement!.getBoundingClientRect().bottom -
        box.bottom +
        (page ? parseFloat(getComputedStyle(page).paddingBottom) : 0);
      setMaxBody(Math.max(280, Math.floor(bottom - top - below)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fitViewport, loading]);

  const frame = (
    <div
      data-slot={flush ? undefined : "data-table"}
      className={cn(
        "flex min-w-0 flex-col",
        !flush &&
          "overflow-hidden rounded-shell border border-border bg-card shadow-(--shadow-shell)",
      )}
    >
      {title && (
        <div className="px-4.5 pt-3.5">
          <h2 className="font-heading text-base leading-snug font-semibold">{title}</h2>
          {note && <p className="text-[0.8125rem] text-foreground-muted">{note}</p>}
        </div>
      )}
      <div className={cn("flex flex-wrap items-center gap-2", flush ? "pb-4" : "p-2.5")}>
        {search && (
          <div className="relative w-full sm:w-72">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
            />
            <Input
              type="search"
              aria-label={search.placeholder}
              placeholder={search.placeholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                table.setPageIndex(0);
              }}
              className="pl-10"
            />
          </div>
        )}
        {filters.map((f) => {
          const column = table.getColumn(f.column);
          return column ? (
            <FacetFilter key={f.column} column={column} filter={f} rows={data} />
          ) : null;
        })}
        {filtering && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery("");
              table.resetColumnFilters();
            }}
          >
            {t("Filtreleri temizle")}
            <X />
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {typeof toolbar === "function"
            ? toolbar(
                table.getSortedRowModel().rows.map((r) => r.original),
                { columns: table.getVisibleLeafColumns().map((c) => c.id), sorting },
              )
            : toolbar}
          {hideable.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" aria-label={t("Sütunları seç")}>
                  <Columns3 />
                  <span className="hidden sm:inline">{t("Sütunlar")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
              >
                <DropdownMenuLabel>{t("Gösterilen sütunlar")}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {hideable.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={c.getIsVisible()}
                    onCheckedChange={(v) => c.toggleVisibility(Boolean(v))}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {below}

      <div
        ref={bodyRef}
        data-slot={flush ? undefined : "data-table-body"}
        className={cn(
          "relative overflow-x-auto",
          !flush && "mx-2 rounded-card border border-border/70 bg-background p-1.5 pt-0",
          maxBody && "overflow-y-auto",
        )}
        style={maxBody ? { maxHeight: maxBody } : undefined}
      >
        <Highlight
          mode="parent"
          controlledItems
          hover
          className="rounded-control bg-surface-muted/80"
          containerClassName="min-w-full w-max"
        >
          <table className="relative z-[1] w-full border-separate border-spacing-0 text-left text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className={cn("z-[2] bg-background", maxBody && "sticky top-0")}>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {selection && (
                    <th scope="col" className={HEAD}>
                      <span>
                        <Checkbox
                          aria-label={
                            chosen.length === selectable.length && chosen.length > 0
                              ? t("Seçimi kaldır")
                              : t("Listedeki {count} kaydın hepsini seç", {
                                  count: selectable.length,
                                })
                          }
                          disabled={selectable.length === 0}
                          checked={
                            chosen.length === 0
                              ? false
                              : chosen.length === selectable.length || "indeterminate"
                          }
                          onCheckedChange={() =>
                            pick(
                              selectable.map((r) => r.id),
                              chosen.length < selectable.length,
                            )
                          }
                        />
                      </span>
                    </th>
                  )}
                  {group.headers.map((header) => {
                    const col = header.column;
                    const sorted = col.getIsSorted();
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === "asc"
                            ? "ascending"
                            : sorted === "desc"
                              ? "descending"
                              : undefined
                        }
                        className={cn(HEAD, resizable && "group/head relative")}
                        style={widths[col.id] ? { width: widths[col.id] } : undefined}
                      >
                        <span className="gap-0.5">
                          {header.isPlaceholder ? null : col.getCanSort() ? (
                            <button
                              type="button"
                              onClick={() => col.toggleSorting(sorted === "asc")}
                              className="-mx-1.5 inline-flex h-7 items-center gap-1 rounded-[5px] px-1.5 hover:bg-foreground/[0.06] hover:text-foreground"
                            >
                              <table.FlexRender header={header} />
                              {sorted === "asc" ? (
                                <ArrowUp className="size-3.5 text-foreground" />
                              ) : sorted === "desc" ? (
                                <ArrowDown className="size-3.5 text-foreground" />
                              ) : (
                                <ChevronsUpDown className="size-3.5 opacity-50" />
                              )}
                            </button>
                          ) : (
                            <table.FlexRender header={header} />
                          )}
                          {headerFilter.has(col.id) && (
                            <HeaderFilter
                              column={col}
                              filter={headerFilter.get(col.id)!}
                              rows={data}
                            />
                          )}
                        </span>
                        {resizable && (
                          <ResizeHandle
                            label={String(col.columnDef.header ?? col.id)}
                            onResize={(width) => resize(col.id, width)}
                          />
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    {Array.from({ length: visibleCount }, (_, j) => (
                      <td key={j} className="h-16 px-4 first:pl-5 last:pr-5">
                        <span
                          className="block h-3 animate-pulse rounded-full bg-surface-muted motion-reduce:animate-none"
                          style={{ width: `${45 + ((i * 7 + j * 13) % 40)}%` }}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              ) : table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={visibleCount} className="px-5 py-8">
                    {data.length === 0 ? (
                      <EmptyState {...empty} />
                    ) : (
                      <EmptyState
                        illustration="search"
                        title={t("Aramanıza uyan kayıt yok")}
                        description={t("Farklı bir kelime deneyin ya da filtreleri kaldırın.")}
                        action={
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setQuery("");
                              table.resetColumnFilters();
                            }}
                          >
                            {t("Filtreleri temizle")}
                          </Button>
                        }
                      />
                    )}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <HighlightItem key={row.id} asChild value={row.id}>
                    <AnimateIcon animateOnHover asChild>
                      <tr
                        className={cn(
                          "[&:not(:last-child)>td]:border-b [&>td]:border-border/60",
                          onRowClick && "cursor-pointer",
                          selection && picked.has(row.id) && "bg-accent-soft/40",
                          rowClassName?.(row.original),
                        )}
                        onClick={
                          onRowClick &&
                          ((e) => {
                            // A control in the row does its own work; selecting text is not a click.
                            if ((e.target as Element).closest("a, button, input, label")) return;
                            if (window.getSelection()?.toString()) return;
                            onRowClick(row.original, e);
                          })
                        }
                      >
                        {selection && (
                          <td className="h-16 p-0 align-middle">
                            {(selection.canSelect?.(row.original) ?? true) && (
                              // The whole cell is the target, so a near miss does not open the row.
                              <label className="flex h-16 cursor-pointer items-center px-4">
                                <Checkbox
                                  aria-label={t("{name}: seç", {
                                    name: selection.label(row.original),
                                  })}
                                  checked={picked.has(row.id)}
                                  onCheckedChange={(on) => pick([row.id], on === true)}
                                />
                              </label>
                            )}
                          </td>
                        )}
                        {row.getVisibleCells().map((cell) => (
                          <td key={cell.id} className="h-16 px-4 align-middle">
                            {widths[cell.column.id] ? (
                              <div
                                className="truncate"
                                // The cell's padding is part of the chosen width.
                                style={{ width: widths[cell.column.id]! - 32 }}
                              >
                                <table.FlexRender cell={cell} />
                              </div>
                            ) : (
                              <table.FlexRender cell={cell} />
                            )}
                          </td>
                        ))}
                      </tr>
                    </AnimateIcon>
                  </HighlightItem>
                ))
              )}
            </tbody>
          </table>
        </Highlight>
      </div>

      {!loading && filtered > 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 py-3 text-[0.8125rem] text-foreground-muted",
            !flush && "px-4 sm:px-5",
          )}
        >
          <p aria-live="polite" className="tabular-nums">
            {rich(
              filtered > size ? msg("{range} / {number} kayıt") : msg("{number} kayıt"),
              {
                range: (
                  <span className="font-medium text-foreground">
                    {countFmt.format(from)}–{countFmt.format(to)}
                  </span>
                ),
                number:
                  filtered > size ? (
                    countFmt.format(filtered)
                  ) : (
                    <span className="font-medium text-foreground">{countFmt.format(filtered)}</span>
                  ),
              },
              { count: filtered },
            )}
            {filtered !== data.length && ` ${t("(toplam {count})", { count: data.length })}`}
          </p>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="hidden sm:inline">{t("Sayfa başına")}</span>
              <Select value={String(size)} onValueChange={(v) => table.setPageSize(Number(v))}>
                <SelectTrigger
                  size="sm"
                  className="w-[4.5rem]"
                  aria-label={t("Sayfa başına kayıt")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {table.getPageCount() > 1 && (
              <Pagination aria-label={t("Sayfalar")} className="relative flex items-center gap-1">
                <PageStep
                  label={t("Önceki sayfa")}
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                >
                  <ChevronLeft />
                </PageStep>
                {pageList(pageIndex, table.getPageCount()).map((p, i) =>
                  p === "gap" ? (
                    <span
                      key={`gap-${i}`}
                      data-slot="pagination-ellipsis"
                      aria-hidden
                      className="w-6 text-center"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      data-slot="pagination-link"
                      aria-label={t("Sayfa {page}", { page: p + 1 })}
                      aria-current={p === pageIndex ? "page" : undefined}
                      onClick={() => table.setPageIndex(p)}
                      className={cn(
                        "h-8 min-w-8 rounded-[8px] border px-2 tabular-nums",
                        p === pageIndex
                          ? "border-border-input bg-background font-medium text-foreground shadow-(--shadow-control)"
                          : "border-transparent hover:bg-surface-muted hover:text-foreground",
                      )}
                    >
                      {p + 1}
                    </button>
                  ),
                )}
                <PageStep
                  label={t("Sonraki sayfa")}
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                >
                  <ChevronRight />
                </PageStep>
              </Pagination>
            )}
          </div>
        </div>
      )}
    </div>
  );
  if (!selection) return frame;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {frame}
      {chosen.length > 0 && (
        <div
          role="region"
          aria-label={t("Seçilen kayıtlar")}
          className="mv-pop sticky bottom-4 z-20 mx-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-shell border border-border bg-background p-2.5 shadow-(--shadow-pop)"
        >
          <p role="status" className="px-2 text-sm font-medium tabular-nums">
            {t("{count} seçili", { count: chosen.length })}
          </p>
          {selection.bar(
            chosen.map((r) => r.original),
            () => setPicked(NONE),
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("Seçimi kaldır")}
            onClick={() => setPicked(NONE)}
          >
            <X />
          </Button>
        </div>
      )}
    </div>
  );
}

function readWidths(raw: string | null): Record<string, number> {
  try {
    const v = JSON.parse(raw ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number"),
    );
  } catch {
    return {};
  }
}

/** The right edge of a header cell. Measures the cell itself, so the first drag does not jump. */
function ResizeHandle({ label, onResize }: { label: string; onResize: (width: number) => void }) {
  const cell = (el: Element) => el.parentElement!.getBoundingClientRect().width;
  return (
    <button
      type="button"
      aria-label={t("{name}: sütun genişliği", { name: label })}
      className="absolute top-3 right-0 h-8 w-2 cursor-col-resize touch-none rounded-full opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100 after:absolute after:inset-y-1.5 after:left-[3px] after:w-0.5 after:rounded-full after:bg-primary"
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0;
        if (!step) return;
        e.preventDefault();
        onResize(cell(e.currentTarget) + step);
      }}
      onPointerDown={(e) => {
        const start = e.clientX;
        const width = cell(e.currentTarget);
        const move = (m: PointerEvent) => onResize(width + m.clientX - start);
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
    />
  );
}

function PageStep({
  label,
  children,
  ...props
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <AnimateIcon animateOnHover asChild>
      <Button variant="secondary" size="icon-sm" aria-label={label} {...props}>
        {children}
      </Button>
    </AnimateIcon>
  );
}

function safeRead(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function filterActive(value: unknown) {
  if (Array.isArray(value)) return value.some(Boolean);
  return typeof value === "string" && value.trim() !== "";
}

/** Filter button in a column header; the editor follows the filter type. */
function HeaderFilter<T extends RowData>({
  column,
  filter,
  rows,
}: {
  column: Column<DataTableFeatures, T>;
  filter: DataTableFilter;
  rows: T[];
}) {
  const value = column.getFilterValue();
  const active = filterActive(value);
  const type = filter.type ?? "select";
  const range = (Array.isArray(value) ? value : ["", ""]) as [string, string];
  const setRange = (i: 0 | 1, v: string) => {
    const next: [string, string] = [...range];
    next[i] = v;
    column.setFilterValue(next.some(Boolean) ? next : undefined);
  };
  const bound = type === "date" ? "date" : "number";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${t("{name} filtresi", { name: filter.title })}${active ? ` (${t("açık")})` : ""}`}
          className={cn(
            "inline-flex size-7 items-center justify-center rounded-[5px] hover:bg-surface-muted hover:text-foreground",
            active && "text-primary",
          )}
        >
          <ListFilter className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        {type === "select" ? (
          <FacetList column={column} filter={filter} rows={rows} />
        ) : type === "text" ? (
          <div className="p-2">
            <Input
              autoFocus
              aria-label={t("{name} içerir", { name: filter.title })}
              placeholder={t("İçerir…")}
              value={typeof value === "string" ? value : ""}
              onChange={(e) => column.setFilterValue(e.target.value || undefined)}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 p-2 text-xs text-foreground-muted">
            <label className="flex flex-col gap-1">
              {type === "date" ? t("Başlangıç") : t("En az")}
              <Input type={bound} value={range[0]} onChange={(e) => setRange(0, e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              {type === "date" ? t("Bitiş") : t("En çok")}
              <Input type={bound} value={range[1]} onChange={(e) => setRange(1, e.target.value)} />
            </label>
          </div>
        )}
        {active && (
          <div className="border-t border-border p-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => column.setFilterValue(undefined)}
            >
              {t("Filtreyi temizle")}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function FacetFilter<T extends RowData>({
  column,
  filter,
  rows,
}: {
  column: Column<DataTableFeatures, T>;
  filter: DataTableFilter;
  rows: T[];
}) {
  const selected = new Set((column.getFilterValue() as string[] | undefined) ?? []);
  const chosen = (filter.options ?? []).filter((o) => selected.has(o.value));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className={cn(
            selected.size > 0 && "border-primary/50 bg-accent-soft/50 hover:bg-accent-soft",
          )}
        >
          <PlusCircle className={cn(selected.size > 0 && "rotate-45 text-primary")} />
          {filter.title}
          {chosen.length > 0 && (
            <>
              <span aria-hidden className="mx-0.5 h-4 w-px bg-border-strong/50" />
              <span className="max-w-40 truncate font-normal text-on-accent-soft">
                {chosen.length <= 2
                  ? chosen.map((o) => o.label).join(", ")
                  : t("{count} seçili", { count: chosen.length })}
              </span>
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0">
        <FacetList column={column} filter={filter} rows={rows} />
        {selected.size > 0 && (
          <div className="border-t border-border p-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => column.setFilterValue(undefined)}
            >
              {t("Seçimi temizle")}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The choices of a select filter, with row counts. */
function FacetList<T extends RowData>({
  column,
  filter,
  rows,
}: {
  column: Column<DataTableFeatures, T>;
  filter: DataTableFilter;
  rows: T[];
}) {
  const [find, setFind] = useState("");
  const all = filter.options ?? [];
  const selected = new Set((column.getFilterValue() as string[] | undefined) ?? []);
  // Counts over all rows, so a choice never disappears while another filter is on.
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    const accessor = column.accessorFn;
    if (!accessor) return m;
    rows.forEach((r, i) => {
      const v = accessor(r, i);
      for (const item of Array.isArray(v) ? v : [v])
        m.set(String(item), (m.get(String(item)) ?? 0) + 1);
    });
    return m;
  }, [rows, column.accessorFn]);
  const options = all.filter((o) => norm(o.label).includes(norm(find.trim())));
  const set = (next: Set<string>) => column.setFilterValue(next.size ? [...next] : undefined);

  return (
    <>
      {all.length > 7 && (
        <div className="border-b border-border p-1.5">
          <Input
            autoFocus
            aria-label={t("{name} içinde ara", { name: filter.title })}
            placeholder={t("{name} ara", { name: filter.title })}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            className="h-8 border-0 shadow-none focus-visible:shadow-none"
          />
        </div>
      )}
      <div role="group" aria-label={filter.title} className="max-h-72 overflow-y-auto p-1">
        {options.length === 0 && (
          <p className="px-2.5 py-3 text-sm text-foreground-muted">{t("Sonuç yok")}</p>
        )}
        {options.map((o) => {
          const on = selected.has(o.value);
          return (
            <label
              key={o.value}
              className="flex h-9 cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-sm hover:bg-surface-muted"
            >
              <Checkbox
                checked={on}
                onCheckedChange={() => {
                  const next = new Set(selected);
                  if (on) next.delete(o.value);
                  else next.add(o.value);
                  set(next);
                }}
              />
              <span className="flex-1 truncate">{o.label}</span>
              <span className="font-mono text-xs text-foreground-muted tabular-nums">
                {counts.get(o.value) ?? 0}
              </span>
            </label>
          );
        })}
      </div>
    </>
  );
}
