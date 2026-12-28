import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Button,
  cn,
  controlClass,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  MoneyInput,
} from "@motivera/ui";
import { moneyText } from "@motivera/shared";
import { ChevronDown } from "@motivera/ui/icons";
import { useState } from "react";
import { type Chosen, isRange, type ReportRow } from "./report-filter";
import { formatDay, type ReportColumn, shown } from "./report-defs";

export const chosenCount = (chosen: Chosen) =>
  Object.values(chosen).filter((v) => v.some(Boolean)).length;

/** The chosen filters as one sentence, for the closed panel, the PDF and the log. */
export function chosenText(columns: ReportColumn[], chosen: Chosen): string {
  return columns
    .flatMap((c) => {
      const v = chosen[c.key];
      if (!v?.some(Boolean)) return [];
      const value = isRange(c.kind)
        ? [0, 1]
            .map((i) =>
              v[i]
                ? c.money
                  ? moneyText(v[i])
                  : c.kind === "number"
                    ? v[i]
                    : formatDay(v[i])
                : "…",
            )
            .join(" – ")
        : v.map((x) => c.options?.[x] ?? x).join(", ");
      return `${c.label}: ${value}`;
    })
    .join(" · ");
}

/** A searchable list with a check box per value, closed to one line. */
function MultiSelect({
  column,
  rows,
  value,
  onChange,
  id,
}: {
  column: ReportColumn;
  rows: ReportRow[];
  value: string[];
  onChange: (v: string[]) => void;
  id: string;
}) {
  const [query, setQuery] = useState("");
  const options = [
    ...new Map(
      rows.flatMap((r) => {
        const raw = String(r[column.key] ?? "");
        return raw
          ? [[raw, { raw, label: shown(column, r), id: String(r[column.idKey ?? ""] ?? raw) }]]
          : [];
      }),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label, "tr"));
  const q = query.toLocaleLowerCase("tr");
  const found = options.filter((o) => o.label.toLocaleLowerCase("tr").includes(q));
  const first = value[0];
  return (
    <Popover onOpenChange={() => setQuery("")}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          className={cn(
            controlClass,
            "flex h-10 w-full items-center justify-between gap-2 px-3.5 text-left text-sm",
            value.length && "border-primary",
          )}
        >
          <span className="truncate">
            {value.length === 0
              ? t("Tümü")
              : value.length === 1
                ? (column.options?.[first!] ?? first)
                : t("{count} seçili", { count: value.length })}
          </span>
          <ChevronDown className="size-4 shrink-0 text-foreground-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        {options.length > 7 && (
          <Input
            type="search"
            aria-label={t("{name}: ara", { name: column.label })}
            placeholder={t("Ara")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="mb-2"
          />
        )}
        <ul className="max-h-64 overflow-y-auto">
          {found.map((o) => (
            <li key={o.raw}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-surface-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={value.includes(o.raw)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked ? [...value, o.raw] : value.filter((v) => v !== o.raw),
                    )
                  }
                />
                {column.kind === "person" && <Avatar name={o.label} id={o.id} size={24} />}
                <span className="min-w-0 truncate">{o.label}</span>
              </label>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-2 py-1.5 text-sm text-foreground-muted">{t("Sonuç yok")}</li>
          )}
        </ul>
        {value.length > 0 && (
          <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={() => onChange([])}>
            {t("Seçimi kaldır")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Every filter of a report in an even grid under the toolbar. */
export function FilterPanel({
  columns,
  rows,
  chosen,
  onChange,
}: {
  columns: ReportColumn[];
  rows: ReportRow[];
  chosen: Chosen;
  onChange: (c: Chosen) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t("Filtreler")}
      className="mb-4 rounded-card border border-border bg-surface-muted/40 p-4"
    >
      <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {columns
          .filter((c) => c.kind !== "text" && !c.subject)
          .map((c) => {
            const value = chosen[c.key] ?? [];
            const set = (v: string[]) => onChange({ ...chosen, [c.key]: v });
            return (
              <Field key={c.key} label={c.label}>
                {(p) =>
                  isRange(c.kind) ? (
                    <div className="flex gap-2">
                      {[0, 1].map((i) =>
                        c.money ? (
                          <MoneyInput
                            key={i}
                            {...(i === 0 ? p : {})}
                            aria-label={`${c.label}, ${i ? t("en çok") : t("en az")}`}
                            placeholder={i ? t("En çok") : t("En az")}
                            value={value[i] ?? ""}
                            onChange={(v) => {
                              const next = [value[0] ?? "", value[1] ?? ""];
                              next[i] = v;
                              set(next);
                            }}
                          />
                        ) : (
                          <Input
                            key={i}
                            {...(i === 0 ? p : {})}
                            type={c.kind === "number" ? "number" : "date"}
                            aria-label={`${c.label}, ${i ? t("en çok") : t("en az")}`}
                            placeholder={i ? t("En çok") : t("En az")}
                            value={value[i] ?? ""}
                            onChange={(e) => {
                              const next = [value[0] ?? "", value[1] ?? ""];
                              next[i] = e.target.value;
                              set(next);
                            }}
                          />
                        ),
                      )}
                    </div>
                  ) : (
                    <MultiSelect id={p.id} column={c} rows={rows} value={value} onChange={set} />
                  )
                }
              </Field>
            );
          })}
      </div>
      {chosenCount(chosen) > 0 && (
        <Button size="sm" variant="ghost" className="mt-3" onClick={() => onChange({})}>
          {t("Filtreleri temizle")}
        </Button>
      )}
    </div>
  );
}
