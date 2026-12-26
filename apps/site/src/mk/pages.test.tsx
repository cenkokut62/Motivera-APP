import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadLegal } from "../legal/load";
import Site from "./app";
import { LANGS, ROUTES, misses, parse, path } from "./i18n/core";

// Text split into words for animation arrives already translated, so a plain miss list is noisy.
// ğ, ş and ı exist in none of the other four languages: a miss carrying one is Turkish left over.
// People's and the company's own names are the exception.
const TURKISH = /[ğışĞŞİ]/;
const NAMES =
  /^(Ayşe|Şahin|Yıldırım|Burak|Elif|Deniz|Can|Mehmet|Kaya|Aksoy|Demir|Öztürk)\b|Cera Bilgi|"sicil"|•|^\p{Lu}{2}$/u;

describe("every page in every language", () => {
  for (const [lang] of LANGS as [string, string][])
    it(lang, () => {
      for (const id of ["home", ...ROUTES]) {
        misses.clear();
        const legal = id.startsWith("y/") ? loadLegal(id.slice(2), lang) : undefined;
        const html = renderToString(<Site lang={lang} id={id} legal={legal} />);
        expect(html, `${lang} ${id}`).toContain("<h1");
        expect(parse(path(id, lang))).toEqual({ lang, id });
        expect(
          [...misses].filter((m) => TURKISH.test(m) && !NAMES.test(m)),
          `${lang} ${id}`,
        ).toEqual([]);
      }
    });
});
