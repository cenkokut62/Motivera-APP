import { loadCatalog, storedLocale } from "@motivera/ui/i18n";
import { CATALOGS } from "./locales";

// After a deploy an open tab still points at old chunk names, which no longer exist (the server answers with
// index.html). Reload once to pick up the new build; the flag stops a reload loop if the failure is something else.
window.addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("chunk-reload")) return;
  sessionStorage.setItem("chunk-reload", "1");
  e.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () =>
  setTimeout(() => sessionStorage.removeItem("chunk-reload"), 10_000),
);

// The catalog has to be in place before any page module runs: labels are read at import time.
async function start() {
  const locale = storedLocale();
  if (locale !== "tr") {
    // A catalog that will not load must not leave a blank page: the Turkish source text shows instead.
    try {
      loadCatalog(locale, (await CATALOGS[locale]()).default);
    } catch {
      // handled above: a stale chunk reloads once, anything else stays Turkish
    }
  }
  await import("./app");
}

void start();
