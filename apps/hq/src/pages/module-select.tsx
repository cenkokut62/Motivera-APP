import {
  FEATURES,
  type FeatureKey,
  PACKAGE_MODULES,
  withNeeds,
  withoutFeatures,
} from "@motivera/shared";
import {
  Button,
  Checkbox,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  Tooltip,
  cn,
  controlClass,
  toast,
  Rows,
} from "@motivera/ui";
import { ChevronDown, X } from "@motivera/ui/icons";
import { type KeyboardEvent, useId, useMemo, useRef, useState } from "react";

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");
export const featureLabels = (features: FeatureKey[]) =>
  features.map((f) => FEATURES[f].label).join(", ");

/** Which modules a package contains: a searchable multi-select, then one row per chosen module. */
export function ModuleSelect({
  value,
  onChange,
  error,
}: {
  value: FeatureKey[];
  onChange: (next: FeatureKey[]) => void;
  error?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const chosen = PACKAGE_MODULES.filter((m) => m.features.some((f) => value.includes(f)));
  const found = useMemo(() => {
    const q = fold(query.trim());
    return PACKAGE_MODULES.filter((m) =>
      [m.label, ...m.features.flatMap((f) => [FEATURES[f].label, FEATURES[f].description])].some(
        (t) => fold(t).includes(q),
      ),
    );
  }, [query]);

  function add(features: FeatureKey[]) {
    const next = withNeeds([...value, ...features]);
    const extra = next.filter((f) => !value.includes(f) && !features.includes(f));
    onChange(next);
    if (extra.length > 0)
      toast.info(`Birlikte eklendi: ${featureLabels(extra)}`, {
        description: "Seçtiğiniz özellik buna bağlı çalışır.",
      });
  }
  function remove(features: FeatureKey[]) {
    const next = withoutFeatures(value, features);
    const extra = value.filter((f) => !next.includes(f) && !features.includes(f));
    onChange(next);
    if (extra.length > 0)
      toast.info(`Birlikte çıkarıldı: ${featureLabels(extra)}`, {
        description: "Çıkardığınız özelliğe bağlı çalışıyordu.",
        action: { label: "Geri al", onClick: () => onChange(value) },
      });
  }
  const toggle = (m: (typeof PACKAGE_MODULES)[number]) =>
    m.features.every((f) => value.includes(f)) ? remove(m.features) : add(m.features);

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && found.length > 0) {
      e.preventDefault();
      const next = (active + step + found.length) % found.length;
      setActive(next);
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (found[active]) toggle(found[active]);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setQuery("");
          setActive(0);
        }}
      >
        <PopoverTrigger
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(
            controlClass,
            "flex h-11 items-center justify-between gap-3 px-3.5 text-left text-sm",
          )}
        >
          <span className={cn("truncate", chosen.length === 0 && "text-foreground-muted")}>
            {chosen.length === 0
              ? "Modül seçin"
              : chosen.length === PACKAGE_MODULES.length
                ? "Bütün modüller"
                : chosen.map((m) => m.label).join(", ")}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-[0.8125rem] text-foreground-muted tabular-nums">
            {chosen.length} / {PACKAGE_MODULES.length}
            <ChevronDown aria-hidden className="size-4" />
          </span>
        </PopoverTrigger>
        <PopoverContent className="flex w-(--radix-popover-trigger-width) min-w-72 flex-col">
          <div className="border-b border-border p-2">
            <Input
              role="combobox"
              aria-label="Modül ara"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={found[active] ? `${id}-${found[active].key}` : undefined}
              placeholder="Modül ya da özellik arayın, örn. sohbet"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          <div
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-label="Modüller"
            aria-multiselectable
            className="max-h-[min(22rem,50vh)] overflow-y-auto p-1"
          >
            {found.map((m, i) => {
              const on = m.features.filter((f) => value.includes(f)).length;
              return (
                <div
                  key={m.key}
                  id={`${id}-${m.key}`}
                  role="option"
                  aria-selected={on > 0}
                  onClick={() => toggle(m)}
                  onPointerMove={() => setActive(i)}
                  className={cn(
                    "flex cursor-default items-start gap-3 rounded-[8px] px-2.5 py-2",
                    i === active && "bg-surface-muted",
                  )}
                >
                  <Checkbox
                    tabIndex={-1}
                    aria-hidden
                    className="pointer-events-none mt-0.5"
                    checked={on === 0 ? false : on === m.features.length || "indeterminate"}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">{m.label}</span>
                    <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                      {m.features.length > 1
                        ? featureLabels(m.features)
                        : FEATURES[m.features[0]!].description}
                    </span>
                  </span>
                </div>
              );
            })}
            {found.length === 0 && (
              <p className="px-2.5 py-6 text-center text-sm text-foreground-muted">
                Bu adla bir modül yok.
              </p>
            )}
          </div>
          <div className="flex justify-between gap-2 border-t border-border p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(PACKAGE_MODULES.flatMap((m) => m.features))}
            >
              Tümünü seç
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>
              Temizle
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {error && (
        <p id={`${id}-error`} className="text-[0.8125rem] font-medium text-danger">
          {error}
        </p>
      )}

      {chosen.length > 0 && (
        <div className="rounded-control border border-border p-1">
          <Rows>
            {chosen.map((m) => {
              const on = m.features.filter((f) => value.includes(f));
              return (
                <li key={m.key} className="flex flex-col gap-2 px-3 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-sm font-semibold">{m.label}</span>
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {m.features.length > 1
                          ? `${m.features.length} özellikten ${on.length} tanesi açık`
                          : FEATURES[m.features[0]!].description}
                      </span>
                    </div>
                    <Tooltip content="Paketten çıkar">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${m.label} modülünü paketten çıkar`}
                        onClick={() => remove(on)}
                      >
                        <X />
                      </Button>
                    </Tooltip>
                  </div>
                  {m.features.length > 1 && (
                    <div className="grid gap-x-6 sm:grid-cols-2">
                      {m.features.map((f) => (
                        <label
                          key={f}
                          className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm"
                        >
                          {FEATURES[f].label}
                          <Switch
                            checked={value.includes(f)}
                            onCheckedChange={(c) => (c ? add([f]) : remove([f]))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </Rows>
        </div>
      )}
    </div>
  );
}
