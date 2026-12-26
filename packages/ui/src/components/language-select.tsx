// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- typings must travel with the source to every app
/// <reference path="../flags.d.ts" />
import DE from "country-flag-icons/string/3x2/DE";
import ES from "country-flag-icons/string/3x2/ES";
import FR from "country-flag-icons/string/3x2/FR";
import GB from "country-flag-icons/string/3x2/GB";
import TR from "country-flag-icons/string/3x2/TR";
import { LOCALES, type Locale, storedLocale, t } from "../i18n";
import { cn } from "../lib";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

// Each language is named in itself, so it can be found whatever is on screen.
const LANGUAGES: Record<Locale, { name: string; flag: string }> = {
  tr: { name: "Türkçe", flag: TR },
  en: { name: "English", flag: GB },
  de: { name: "Deutsch", flag: DE },
  fr: { name: "Français", flag: FR },
  es: { name: "Español", flag: ES },
};

export function LanguageSelect({
  onChange,
  className,
}: {
  onChange: (locale: Locale) => void;
  className?: string;
}) {
  return (
    <Select value={storedLocale()} onValueChange={(v) => onChange(v as Locale)}>
      <SelectTrigger size="sm" aria-label={t("Dil")} className={cn("w-40", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LOCALES.map((l) => (
          <SelectItem key={l} value={l}>
            <span className="inline-flex items-center gap-2" lang={l}>
              <span
                aria-hidden
                className="h-3 w-[1.125rem] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 [&>svg]:block [&>svg]:size-full"
                dangerouslySetInnerHTML={{ __html: LANGUAGES[l].flag }}
              />
              {LANGUAGES[l].name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
