import type { PublicPlan } from "@motivera/shared";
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

// Shaped like GET /v1/plans, so the price cards render in the tests.
const plan = (name: string, over: Partial<PublicPlan>): PublicPlan => ({
  name,
  tagline: null,
  badge: null,
  isFeatured: false,
  monthlyPrice: 14000,
  yearlyPrice: 142800,
  minSeats: 5,
  storageGb: 2,
  smsPerMonth: 100,
  flowLimit: 10,
  features: ["flows", "leave"],
  highlights: [],
  ...over,
});
const PLANS = [
  plan("Başlangıç", {}),
  plan("Profesyonel", { isFeatured: true, features: ["flows", "leave", "advance"], flowLimit: 50 }),
  plan("Kurumsal", { features: ["flows", "leave", "advance", "api"], flowLimit: null }),
];

describe("prices", () => {
  it("come from the packages, not from code", () => {
    const html = renderToString(<Site lang="tr" id="fiyat" plans={PLANS} />);
    expect(html).toContain("%15 indirim");
    expect(html).toContain("Bir alt paketteki her şey, artı:");
    expect(renderToString(<Site lang="tr" id="fiyat" />)).toContain(
      "Güncel fiyatlar şu an gösterilemiyor",
    );
  });
});

describe("every page in every language", () => {
  for (const [lang] of LANGS as [string, string][])
    it(lang, () => {
      for (const id of ["home", ...ROUTES]) {
        misses.clear();
        const legal = id.startsWith("y/") ? loadLegal(id.slice(2), lang) : undefined;
        const html = renderToString(<Site lang={lang} id={id} legal={legal} plans={PLANS} />);
        expect(html, `${lang} ${id}`).toContain("<h1");
        expect(parse(path(id, lang))).toEqual({ lang, id });
        expect(
          [...misses].filter((m) => TURKISH.test(m) && !NAMES.test(m)),
          `${lang} ${id}`,
        ).toEqual([]);
      }
    });
});
