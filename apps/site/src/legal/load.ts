import { readFileSync } from "node:fs";
import path from "node:path";
import { TERMS_VERSION } from "@motivera/shared";
import { marked } from "marked";

/**
 * Turkish texts are the Markdown in content/legal (front matter: title, version stored with each signup
 * consent, updated). content/legal-i18n holds the translations; the Turkish text binds.
 */
export interface LegalDoc {
  title: string;
  version: string;
  updated: string;
  html: string;
  local: boolean;
}

const file = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), "content", ...parts), "utf8");

export function loadLegal(slug: string, lang: string): LegalDoc {
  let doc: LegalDoc | undefined;
  if (lang !== "tr") {
    const all = JSON.parse(file("legal-i18n", `${lang}.json`)) as Record<string, LegalDoc>;
    if (all[slug]) doc = { ...all[slug], local: true };
  }
  if (!doc) {
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file("legal", `${slug}.md`));
    if (!match) throw new Error(`Missing front matter in ${slug}.md`);
    const meta = Object.fromEntries(
      match[1]!.split("\n").map((line) => {
        const i = line.indexOf(":");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }),
    ) as { title: string; version: string; updated: string };
    const html = marked.parse(match[2]!, { async: false, breaks: true });
    doc = { ...meta, html, local: false };
  }
  if (doc.version !== TERMS_VERSION)
    throw new Error(`${slug} (${lang}) version ${doc.version} != TERMS_VERSION ${TERMS_VERSION}`);
  return doc;
}
