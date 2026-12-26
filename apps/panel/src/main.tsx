import { loadCatalog, storedLocale } from "@motivera/ui/i18n";
import { CATALOGS } from "./locales";

// The catalog has to be in place before any page module runs: labels are read at import time.
async function start() {
  const locale = storedLocale();
  if (locale !== "tr") loadCatalog(locale, (await CATALOGS[locale]()).default);
  await import("./app");
}

void start();
