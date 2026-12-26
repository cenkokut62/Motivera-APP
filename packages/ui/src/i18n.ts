import { setSharedLanguage } from "@motivera/shared";
import { Fragment, type ReactNode, createElement } from "react";

/**
 * The interface language. The Turkish sentence is the key: what has no translation yet stays Turkish,
 * and apps that never load a catalog (HQ) are unaffected. Changing the language reloads the page, so
 * labels written at module level need no hooks.
 */
export const LOCALES = ["tr", "en", "de", "fr", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export type Catalog = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;

const STORE = "motivera.lang";
const DATE_LOCALES: Record<Locale, string> = {
  tr: "tr-TR",
  en: "en-GB",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
};

export const isLocale = (v: unknown): v is Locale => (LOCALES as readonly unknown[]).includes(v);

export function storedLocale(): Locale {
  const v = globalThis.localStorage?.getItem(STORE);
  return isLocale(v) ? v : "tr";
}

export const storeLocale = (l: Locale) => globalThis.localStorage?.setItem(STORE, l);

let current: Locale = "tr";
let catalog: Catalog = {};
let turkish = new Map<string, string[]>();

export function loadCatalog(locale: Locale, entries: Catalog) {
  current = locale;
  catalog = entries;
  turkish = new Map();
  for (const [key, shown] of Object.entries(entries))
    if (typeof shown === "string")
      turkish.set(shown, [...(turkish.get(shown) ?? []), key.split("|")[0]!]);
  if (globalThis.document) globalThis.document.documentElement.lang = locale;
}

/** For dates only: money and numbers stay Turkish, so an amount is never read wrong. */
export const dateLocale = () => DATE_LOCALES[current];

/** The Turkish wording(s) behind a shown label, for text typed or imported in Turkish. */
export const turkishOf = (shown: string) => turkish.get(shown) ?? [];

/** Runs `fn` as if the panel were Turkish: for sentences that are saved and others will read. */
export function inTurkish<T>(fn: () => T): T {
  const shown = [current, catalog] as const;
  current = "tr";
  catalog = {};
  try {
    return fn();
  } finally {
    [current, catalog] = shown;
  }
}

/** For labels translated at module level: gives the Turkish one back while `inTurkish` runs. */
export const asShown = (label: string) =>
  current === "tr" ? (turkish.get(label)?.[0] ?? label) : label;

/** `{name}` is replaced from `vars`; `vars.count` picks the plural form; `context` separates homonyms. */
export function t(key: string, vars?: Record<string, string | number>, context?: string): string {
  const hit = catalog[context ? `${key}|${context}` : key];
  const text =
    typeof hit === "string"
      ? hit
      : (hit?.[new Intl.PluralRules(current).select(Number(vars?.count))] ?? hit?.other ?? key);
  return vars
    ? text.replace(/\{(\w+)\}/g, (m, name: string) => {
        const v = vars[name];
        // Numbers are written the Turkish way in every language, like money.
        return v === undefined ? m : typeof v === "number" ? v.toLocaleString("tr-TR") : v;
      })
    : text;
}

/** A sentence with links or bold words inside: `{name}` takes the element, wherever the language puts it. */
export function rich(
  key: string,
  nodes: Record<string, ReactNode>,
  vars?: Record<string, string | number>,
) {
  const parts = t(key, vars).split(/\{(\w+)\}/);
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? nodes[p] : p)));
}

/** Marks a label that is translated later, where it is shown: `t(SECTION.title)`. */
export const msg = (key: string) => key;

// Sentences the shared package builds follow the screen's language.
setSharedLanguage(t, dateLocale);
