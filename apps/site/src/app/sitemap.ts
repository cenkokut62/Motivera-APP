import { readdirSync } from "node:fs";
import path from "node:path";
import type { MetadataRoute } from "next";

/** The home page and every legal page; each legal text has a route of the same name. */
export default function sitemap(): MetadataRoute.Sitemap {
  const legal = readdirSync(path.join(process.cwd(), "content/legal"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.slice(0, -3))
    .sort();
  return ["", ...legal].map((slug) => ({ url: `https://motivera.app/${slug}` }));
}
