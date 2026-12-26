import type { Catalog, Locale } from "@motivera/ui/i18n";

/** Turkish is the source text, so it has no catalog. */
export const CATALOGS: Record<Exclude<Locale, "tr">, () => Promise<{ default: Catalog }>> = {
  en: () => import("./en"),
  de: () => import("./de"),
  fr: () => import("./fr"),
  es: () => import("./es"),
};
