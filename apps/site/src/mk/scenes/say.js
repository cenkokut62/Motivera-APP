// Scene texts go through t() so a test can list them; Turkish is the key, as in the rest of the site.
import { lang, tr } from "../i18n/core";

const LOCALE = { tr: "tr-TR", en: "en-GB", de: "de-DE", fr: "fr-FR", es: "es-ES" };

export const t = (key, vars) => {
  const text = tr(key);
  return vars ? text.replace(/\{(\w+)\}/g, (_, name) => vars[name]) : text;
};
/** Marks a key kept in data and translated where it is shown. */
export const k = (key) => key;
export const num = (n) => n.toLocaleString(LOCALE[lang] ?? LOCALE.tr);
export const money = (n) => `${num(n)} ₺`;
