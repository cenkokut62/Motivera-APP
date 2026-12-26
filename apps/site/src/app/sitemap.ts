import type { MetadataRoute } from "next";
import { LANGS, ROUTES, path } from "../mk/i18n/core";

const SECTIONS = ["ozellikler", "yolculuk", "roller"];

/** Every page in every language; section pages of the home page are left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["home", ...ROUTES.filter((id) => !SECTIONS.includes(id))].flatMap((id) =>
    LANGS.map(([lang]) => ({ url: `https://motivera.app${path(id, lang)}` })),
  );
}
