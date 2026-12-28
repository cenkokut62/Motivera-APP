// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- typings must travel with the source to every app
/// <reference path="../flags.d.ts" />
"use client";
import { dateLocale, t } from "../i18n";
import {
  AsYouType,
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/min";
import TR_FLAG from "country-flag-icons/string/3x2/TR";
import { ChevronDown } from "../icons";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../lib";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { SearchList, SearchSelect } from "./search-select";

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

const regionNames = new Intl.DisplayNames([dateLocale()], { type: "region" });
const countryName = (c: string) => regionNames.of(c) ?? c;
const turkeyFirst = (a: { code: string; name: string }, b: { code: string; name: string }) =>
  a.code === "TR" ? -1 : b.code === "TR" ? 1 : a.name.localeCompare(b.name, "tr");

/** Every country by its ISO 3166-1 code and Turkish name, Türkiye first. */
export const COUNTRIES: [string, string][] = getCountries()
  // Ascension and Tristan da Cunha have a dial code but are parts of Saint Helena, not countries.
  .filter((c) => c !== "AC" && c !== "TA")
  .map((c) => ({ code: c, name: countryName(c) }))
  .sort(turkeyFirst)
  .map((c) => [c.code, c.name]);

/** Country by flag, name and code; `value` is the ISO code. */
export function CountrySelect(
  props: Omit<
    ComponentProps<typeof SearchSelect>,
    "options" | "label" | "onOpen" | "searchPlaceholder"
  >,
) {
  const [flags, setFlags] = useState<FlagSet | null>(flagCache);
  const load = () => !flags && void loadFlags().then(setFlags);
  useEffect(() => {
    if (props.value && props.value !== "TR") load();
  }, [props.value]);
  const options = useMemo(
    () =>
      COUNTRIES.map(([code, name]) => ({
        value: code,
        label: name,
        detail: code,
        icon: <Flag country={code} flags={flags} />,
      })),
    [flags],
  );
  return (
    <SearchSelect
      {...props}
      label={t("Ülkeler")}
      searchPlaceholder={t("Ülke veya kod ara")}
      options={options}
      onOpen={load}
    />
  );
}

/** "+905321234567" -> "+90 532 123 45 67"; anything unparsable is returned as is. */
export function formatPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const p = parsePhoneNumberFromString(e164);
  return p ? p.formatInternational() : e164;
}

/** The number in its country's international grouping, without the code the picker shows. */
function display(country: CountryCode, digits: string) {
  const dial = `+${getCountryCallingCode(country)}`;
  const parsed = parsePhoneNumberFromString(digits, country);
  const all = parsed?.isValid()
    ? parsed.formatInternational()
    : new AsYouType().input(dial + digits);
  return all.slice(dial.length).trim();
}

/** Read-only number: flag, country code and the local grouping. */
export function PhoneText({ value, className }: { value: string; className?: string }) {
  const p = parsePhoneNumberFromString(value);
  const [flags, setFlags] = useState<FlagSet | null>(flagCache);
  useEffect(() => {
    if (p?.country && p.country !== "TR" && !flags) void loadFlags().then(setFlags);
  }, [p?.country, flags]);
  if (!p?.country) return <span className={cn("tabular-nums", className)}>{value}</span>;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums", className)}
    >
      <Flag country={p.country} flags={flags} />
      {p.formatInternational()}
    </span>
  );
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
  const all = useMemo(
    () =>
      (countries ?? getCountries())
        .map((c) => ({ code: c, name: countryName(c), dial: `+${getCountryCallingCode(c)}` }))
        .sort(turkeyFirst),
    [countries],
  );
  const single = all.length === 1;

  const trigger = (
    <button
      type="button"
      disabled={single}
      aria-label={`${t("Ülke kodu")}: ${countryName(value)} +${getCountryCallingCode(value)}`}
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
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-72 p-0">
        <SearchList
          label={t("Ülkeler")}
          placeholder={t("Ülke veya kod ara")}
          options={all.map((c) => ({
            value: c.code,
            label: c.name,
            detail: c.dial,
            icon: <Flag country={c.code} flags={flags} />,
          }))}
          value={value}
          onPick={(c) => {
            onChange(c as CountryCode);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
