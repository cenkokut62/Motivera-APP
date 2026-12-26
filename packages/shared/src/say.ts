// Sentences and dates this package builds for a screen. Turkish until an app with a language switcher
// hands over its translator; the BFF never does.
type Say = (text: string, vars?: Record<string, string | number>) => string;

let translate: Say = (text, vars) =>
  text.replace(/\{(\w+)\}/g, (m, name: string) => String(vars?.[name] ?? m));
let locale = () => "tr-TR";

export function setSharedLanguage(say: Say, dateLocale: () => string) {
  translate = say;
  locale = dateLocale;
}

export const phrase: Say = (text, vars) => translate(text, vars);
export const sayLocale = () => locale();
