"use client";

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
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns3,
  PlusCircle,
  Search,
  X,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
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

export interface FacetOption {
  value: string;
  label: string;
}

export interface DataTableFilter {
  /** Column id whose def uses `filterFn: facetFilter`. */
  column: string;
  title: string;
  options: FacetOption[];
}

const PAGE_SIZES = [10, 20, 50, 100];
const norm = (s: string) => s.toLocaleLowerCase("tr-TR");
const countFmt = new Intl.NumberFormat("tr-TR");

export function DataTable<T extends RowData>({
  data,
  columns,
  getRowId,
  loading,
  search,
  filters = [],
  initialSort,
  pageSize = 20,
  toolbar,
  empty,
  caption,
  rowClassName,
}: {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  /** Text box over the rows: placeholder and the text each row is searched by. */
  search?: { placeholder: string; text: (row: T) => string };
  filters?: DataTableFilter[];
  initialSort?: { id: string; desc?: boolean };
  pageSize?: number;
  /** Extra controls on the right of the toolbar (export, view switch). */
  toolbar?: ReactNode;
  /** What the table holds and the next step when there are no rows at all (MASTER §8). */
  empty: {
    title: string;
    description?: ReactNode;
    illustration?: IllustrationName;
    action?: ReactNode;
  };
  /** Accessible name of the table. */
  caption: string;
  rowClassName?: (row: T) => string | undefined;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = norm(query.trim());
    return q && search ? data.filter((r) => norm(search.text(r)).includes(q)) : data;
  }, [data, query, search]);

  const table = useTable({
    features: dataTableFeatures,
    columns,
    data: rows,
    getRowId,
    initialState: {
      pagination: { pageIndex: 0, pageSize },
      sorting: initialSort ? [{ id: initialSort.id, desc: initialSort.desc ?? false }] : [],
    },
    enableSortingRemoval: false,
  });

  const filtered = table.getFilteredRowModel().rows.length;
  const filtering = query.trim() !== "" || table.state.columnFilters.length > 0;
  const { pageIndex, pageSize: size } = table.state.pagination;
  const from = filtered === 0 ? 0 : pageIndex * size + 1;
  const to = Math.min(filtered, (pageIndex + 1) * size);
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide());
  const visibleCount = table.getVisibleLeafColumns().length;

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-shell bg-background shadow-(--shadow-shell) ring-1 ring-border/70">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 p-3 sm:px-4">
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
            Filtreleri temizle
            <X />
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          {hideable.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" aria-label="Sütunları seç">
                  <Columns3 />
                  <span className="hidden sm:inline">Sütunlar</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Gösterilen sütunlar</DropdownMenuLabel>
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

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-surface/70">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id} className="border-b border-border/70">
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
                      className="h-11 px-4 text-xs font-medium whitespace-nowrap text-foreground-muted first:pl-5 last:pr-5"
                    >
                      {header.isPlaceholder ? null : col.getCanSort() ? (
                        <button
                          type="button"
                          onClick={() => col.toggleSorting(sorted === "asc")}
                          className="-mx-1.5 inline-flex h-7 items-center gap-1 rounded-[5px] px-1.5 hover:bg-surface-muted hover:text-foreground"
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
                      title="Aramanıza uyan kayıt yok"
                      description="Farklı bir kelime deneyin ya da filtreleri kaldırın."
                      action={
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setQuery("");
                            table.resetColumnFilters();
                          }}
                        >
                          Filtreleri temizle
                        </Button>
                      }
                    />
                  )}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className={cn(
                    "border-b border-border/70 transition-colors duration-(--duration-micro) last:border-0 hover:bg-surface/80",
                    rowClassName?.(row.original),
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="h-16 px-4 align-middle first:pl-5 last:pr-5">
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && filtered > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-[13px] text-foreground-muted sm:px-5">
          <p aria-live="polite" className="tabular-nums">
            {filtered > size ? (
              <>
                <span className="font-medium text-foreground">
                  {countFmt.format(from)}–{countFmt.format(to)}
                </span>{" "}
                / {countFmt.format(filtered)} kayıt
              </>
            ) : (
              <>
                <span className="font-medium text-foreground">{countFmt.format(filtered)}</span>{" "}
                kayıt
              </>
            )}
            {filtered !== data.length && ` (toplam ${countFmt.format(data.length)})`}
          </p>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="hidden sm:inline">Sayfa başına</span>
              <Select value={String(size)} onValueChange={(v) => table.setPageSize(Number(v))}>
                <SelectTrigger size="sm" className="w-[72px]" aria-label="Sayfa başına kayıt">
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
            <div className="flex items-center gap-1">
              <span className="mr-2 tabular-nums">
                Sayfa {pageIndex + 1} / {Math.max(1, table.getPageCount())}
              </span>
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label="Önceki sayfa"
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label="Sonraki sayfa"
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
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
  const [find, setFind] = useState("");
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
  const options = filter.options.filter((o) => norm(o.label).includes(norm(find.trim())));
  const set = (next: Set<string>) => column.setFilterValue(next.size ? [...next] : undefined);
  const chosen = filter.options.filter((o) => selected.has(o.value));

  return (
    <Popover onOpenChange={(open) => !open && setFind("")}>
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
                  : `${chosen.length} seçili`}
              </span>
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0">
        {filter.options.length > 7 && (
          <div className="border-b border-border p-1.5">
            <Input
              autoFocus
              aria-label={`${filter.title} içinde ara`}
              placeholder={`${filter.title} ara`}
              value={find}
              onChange={(e) => setFind(e.target.value)}
              className="h-8 border-0 shadow-none focus-visible:shadow-none"
            />
          </div>
        )}
        <div role="group" aria-label={filter.title} className="max-h-72 overflow-y-auto p-1">
          {options.length === 0 && (
            <p className="px-2.5 py-3 text-sm text-foreground-muted">Sonuç yok</p>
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
        {selected.size > 0 && (
          <div className="border-t border-border p-1">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => set(new Set())}>
              Seçimi temizle
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
