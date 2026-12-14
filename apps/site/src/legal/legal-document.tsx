import { readFileSync } from "node:fs";
import path from "node:path";
import { TERMS_VERSION } from "@motivera/shared";
import { marked } from "marked";

// Legal texts live as Markdown in apps/site/content/legal and are rendered at build time.
// Front matter: title, version (stored with each signup consent), updated (dd.mm.yyyy).
export function loadLegal(slug: string) {
  const raw = readFileSync(path.join(process.cwd(), "content/legal", `${slug}.md`), "utf8");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!match) throw new Error(`Missing front matter in ${slug}.md`);
  const meta = Object.fromEntries(
    match[1]!.split("\n").map((line) => {
      const i = line.indexOf(":");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
  ) as { title: string; version: string; updated: string };
  if (meta.version !== TERMS_VERSION)
    throw new Error(`${slug}.md version ${meta.version} != TERMS_VERSION ${TERMS_VERSION}`);
  const body = match[2]!;
  const headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
  return { meta, headings, html: marked.parse(body, { async: false, breaks: true }) };
}

export const headingId = (text: string) =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function LegalDocument({ slug }: { slug: string }) {
  const { meta, headings, html } = loadLegal(slug);
  // Anchor ids on h2 so the table of contents can link to them.
  const withIds = html.replace(
    /<h2>(.*?)<\/h2>/g,
    (_m, inner: string) => `<h2 id="${headingId(inner)}">${inner}</h2>`,
  );

  return (
    <main className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-6 py-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,9fr)] lg:gap-16 lg:py-20">
      <aside className="flex flex-col gap-6 lg:sticky lg:top-20 lg:self-start">
        <a href="/" className="self-start">
          <img src="/motivera-logo-on-light.svg" alt="Motivera ana sayfa" className="h-7 w-auto" />
        </a>
        {headings.length > 0 && (
          <nav
            aria-label="İçindekiler"
            className="hidden flex-col gap-2 border-t border-border pt-6 lg:flex"
          >
            <p className="text-sm font-semibold uppercase tracking-wide text-foreground-muted">
              İçindekiler
            </p>
            {headings.map((h) => (
              <a
                key={h}
                href={`#${headingId(h)}`}
                className="text-sm text-foreground-muted hover:text-foreground"
              >
                {h}
              </a>
            ))}
          </nav>
        )}
      </aside>
      <article className="flex max-w-prose flex-col gap-8">
        <header className="flex flex-col gap-3 border-b border-border pb-8">
          <h1 className="font-heading text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            {meta.title}
          </h1>
          <p className="font-mono text-sm text-foreground-muted">
            Sürüm {meta.version} · Son güncelleme {meta.updated}
          </p>
        </header>
        <div className="legal-prose" dangerouslySetInnerHTML={{ __html: withIds }} />
      </article>
    </main>
  );
}
