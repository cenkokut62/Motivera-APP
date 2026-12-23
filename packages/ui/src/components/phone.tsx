// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- typings must travel with the source to every app
/// <reference path="../flags.d.ts" />
"use client";
import {
  AsYouType,
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/min";
import TR_FLAG from "country-flag-icons/string/3x2/TR";
import { Check, ChevronDown, Search } from "lucide-react";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../lib";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

// Stored and sent as E.164 (+905321234567): the form SMS and Supabase Auth need.
// Shown as the national number without the trunk 0, grouped: 532 123 45 67.

type FlagSet = Record<string, string>;
let flagCache: FlagSet | null = null;
// Only Türkiye ships in the main bundle; other flags load when the picker opens (~150 KB).
const loadFlags = () =>
  import("country-flag-icons/string/3x2").then((m) => (flagCache = m as unknown as FlagSet));

function Flag({ country, flags }: { country: string; flags: FlagSet | null }) {
  const svg = country === "TR" ? TR_FLAG : flags?.[country];
  return (
    <span
      aria-hidden
      className="inline-block h-3.5 w-[1.3125rem] shrink-0 overflow-hidden rounded-[2px] bg-surface-muted shadow-[0_0_0_1px_rgb(0_0_0/0.08)] [&>svg]:size-full"
      // Trusted static SVG strings from country-flag-icons.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

const regionNames = new Intl.DisplayNames(["tr"], { type: "region" });
const countryName = (c: string) => regionNames.of(c) ?? c;

/** "+905321234567" -> "+90 532 123 45 67"; anything unparsable is returned as is. */
export function formatPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const p = parsePhoneNumberFromString(e164);
  return p ? p.formatInternational() : e164;
}

function display(country: CountryCode, digits: string) {
  const parsed = parsePhoneNumberFromString(digits, country);
  if (parsed?.isValid()) return parsed.formatNational().replace(/^0\s?/, "");
  return new AsYouType(country).input(digits);
}

/**
 * Phone number with a flagged country picker. `value` and `onChange` use E.164; an incomplete
 * number comes back as "" so forms can say "eksik" without parsing again.
 */
export function PhoneInput({
  value,
  onChange,
  defaultCountry = "TR",
  countries,
  className,
  size = "md",
  ...inputProps
}: Omit<ComponentProps<"input">, "value" | "onChange" | "size" | "type"> & {
  value: string;
  onChange: (e164: string) => void;
  defaultCountry?: CountryCode;
  /** Limit the picker, e.g. ["TR"] while SMS is Türkiye-only. */
  countries?: CountryCode[];
  size?: "md" | "lg";
}) {
  const initial = useMemo(() => parsePhoneNumberFromString(value || ""), []);
  const [country, setCountry] = useState<CountryCode>(initial?.country ?? defaultCountry);
  const [text, setText] = useState(
    initial ? display(initial.country ?? defaultCountry, initial.nationalNumber) : "",
  );
  const [flags, setFlags] = useState<FlagSet | null>(flagCache);
  const inputRef = useRef<HTMLInputElement>(null);

  // A value set from outside (form reset) replaces what is shown.
  const lastEmitted = useRef(value);
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    const p = parsePhoneNumberFromString(value || "");
    if (p?.country) setCountry(p.country);
    setText(p ? display(p.country ?? country, p.nationalNumber) : "");
  }, [value, country]);

  useEffect(() => {
    if (country !== "TR" && !flags) void loadFlags().then(setFlags);
  }, [country, flags]);

  function emit(c: CountryCode, digits: string) {
    const p = parsePhoneNumberFromString(digits, c);
    const next = p?.isValid() ? p.number : "";
    lastEmitted.current = next;
    onChange(next);
  }

  function onType(raw: string) {
    // Pasted "+49 151 …" or "0090 532 …": switch country from the number itself.
    const intl = raw.trim().replace(/^00/, "+");
    if (intl.startsWith("+")) {
      const p = parsePhoneNumberFromString(intl);
      if (p?.country && (!countries || countries.includes(p.country))) {
        setCountry(p.country);
        setText(display(p.country, p.nationalNumber));
        return emit(p.country, p.nationalNumber);
      }
    }
    const digits = raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 15);
    setText(display(country, digits));
    emit(country, digits);
  }

  const height = size === "lg" ? "h-12 text-base" : "h-10 text-sm";

  return (
    <div className={cn("flex min-w-0", className)}>
      <CountryPicker
        value={country}
        countries={countries}
        flags={flags}
        onOpen={() => !flags && void loadFlags().then(setFlags)}
        onChange={(c) => {
          setCountry(c);
          const digits = text.replace(/\D/g, "");
          setText(display(c, digits));
          emit(c, digits);
          inputRef.current?.focus();
        }}
        className={height}
      />
      <Input
        ref={inputRef}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        value={text}
        onChange={(e) => onType(e.target.value)}
        placeholder={country === "TR" ? "5xx xxx xx xx" : undefined}
        size={size}
        className="-ml-px rounded-l-none tabular-nums focus-visible:z-10"
        {...inputProps}
      />
    </div>
  );
}

function CountryPicker({
  value,
  countries,
  flags,
  onOpen,
  onChange,
  className,
}: {
  value: CountryCode;
  countries?: CountryCode[];
  flags: FlagSet | null;
  onOpen: () => void;
  onChange: (c: CountryCode) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const all = useMemo(() => {
    const list = (countries ?? getCountries()).map((c) => ({
      code: c,
      name: countryName(c),
      dial: `+${getCountryCallingCode(c)}`,
    }));
    list.sort((a, b) =>
      a.code === "TR" ? -1 : b.code === "TR" ? 1 : a.name.localeCompare(b.name, "tr"),
    );
    return list;
  }, [countries]);
  const q = find.trim().toLocaleLowerCase("tr-TR");
  const shown = q
    ? all.filter(
        (c) =>
          c.name.toLocaleLowerCase("tr-TR").includes(q) ||
          c.dial.includes(q) ||
          c.code.toLowerCase() === q,
      )
    : all;
  const single = all.length === 1;

  const trigger = (
    <button
      type="button"
      disabled={single}
      aria-label={`Ülke kodu: ${countryName(value)} +${getCountryCallingCode(value)}`}
      className={cn(
        "relative inline-flex shrink-0 items-center gap-2 rounded-l-control bg-surface px-3 text-foreground shadow-(--shadow-control) ring-1 ring-border-input ring-inset " +
          "transition-colors duration-(--duration-micro) hover:bg-surface-muted focus-visible:z-10 disabled:cursor-default disabled:hover:bg-surface",
        className,
      )}
    >
      <Flag country={value} flags={flags} />
      <span className="tabular-nums">+{getCountryCallingCode(value)}</span>
      {!single && <ChevronDown className="size-3.5 text-foreground-muted" />}
    </button>
  );
  if (single) return trigger;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) onOpen();
        else setFind("");
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-72 p-0">
        <div className="relative border-b border-border">
          <Search
            aria-hidden
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
          />
          <input
            autoFocus
            aria-label="Ülke ara"
            placeholder="Ülke veya kod ara"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            className="h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none placeholder:text-foreground-muted"
          />
        </div>
        <ul role="listbox" aria-label="Ülkeler" className="max-h-72 overflow-y-auto p-1">
          {shown.length === 0 && (
            <li className="px-2.5 py-3 text-sm text-foreground-muted">Sonuç yok</li>
          )}
          {shown.map((c) => (
            <li key={c.code} role="option" aria-selected={c.code === value}>
              <button
                type="button"
                onClick={() => {
                  onChange(c.code);
                  setOpen(false);
                }}
                className="flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-sm hover:bg-surface-muted focus-visible:bg-surface-muted"
              >
                <Flag country={c.code} flags={flags} />
                <span className="flex-1 truncate">{c.name}</span>
                <span className="font-mono text-xs text-foreground-muted tabular-nums">
                  {c.dial}
                </span>
                {c.code === value && <Check className="size-4 text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
