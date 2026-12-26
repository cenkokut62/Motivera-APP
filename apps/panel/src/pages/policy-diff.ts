import { t } from "@motivera/ui/i18n";
import { formatValue, type PolicyParameter } from "./policy-values";

export interface RuleDiff {
  /** By code: the published rule a draft rule changed from. */
  changed: Map<string, PolicyParameter>;
  added: Set<string>;
  removed: PolicyParameter[];
}

const same = (p: PolicyParameter) =>
  JSON.stringify([
    p.sentence,
    p.value,
    p.overrides
      .map((o) => [o.organization_id, o.value] as const)
      .sort((a, b) => a[0].localeCompare(b[0])),
  ]);

/** What a draft does to the published rules; rules are matched by their code. */
export function diffRules(published: PolicyParameter[], draft: PolicyParameter[]): RuleDiff {
  const before = new Map(published.map((p) => [p.code, p]));
  const codes = new Set(draft.map((p) => p.code));
  return {
    changed: new Map(
      draft.flatMap((p) => {
        const old = before.get(p.code);
        return old && same(old) !== same(p) ? [[p.code, old] as const] : [];
      }),
    ),
    added: new Set(draft.filter((p) => !before.has(p.code)).map((p) => p.code)),
    removed: published.filter((p) => !codes.has(p.code)),
  };
}

// The editor writes a blank line after a heading; templates do not. That is not a change.
export const splitHeadings = (body: string) => body.replace(/^(#{2,3} .*)\n(?!\n)/gm, "$1\n\n");

const paragraphs = (body: string) =>
  splitHeadings(body)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

/** Paragraphs that left the text and paragraphs that came in; a move is not a change. */
export function diffText(published: string, draft: string) {
  const a = paragraphs(published);
  const b = paragraphs(draft);
  return { removed: a.filter((p) => !b.includes(p)), added: b.filter((p) => !a.includes(p)) };
}

/** What a version did to the one before it, one line per change. */
export function versionChanges(
  before: { params: PolicyParameter[]; body: string } | undefined,
  after: { params: PolicyParameter[]; body: string },
  roles: ReadonlyMap<string, string>,
): string[] {
  if (!before) return [t("İlk yayın")];
  const rules = diffRules(before.params, after.params);
  const text = diffText(before.body, after.body);
  return [
    ...after.params.flatMap((p) => {
      const old = rules.changed.get(p.code);
      if (!old) return [];
      const from = formatValue(old, old.value, roles);
      const to = formatValue(p, p.value, roles);
      return [from === to ? `${p.label}: ${t("güncellendi")}` : `${p.label}: ${from} → ${to}`];
    }),
    ...after.params
      .filter((p) => rules.added.has(p.code))
      .map((p) => t("Yeni kural: {label}", { label: p.label })),
    ...rules.removed.map((p) => t("Silinen kural: {label}", { label: p.label })),
    ...(text.added.length + text.removed.length ? [t("Metin değişti")] : []),
  ];
}

/** The editor writes HTML entities and trailing break spaces; readers of the plain subset would see them. */
export const plainMarkdown = (body: string) =>
  body
    .replace(/&nbsp;/g, "")
    .replace(/ {2}\n/g, "\n")
    // "<b" typed as text must stay escaped, or it is read back as a tag.
    .replace(/&lt;(?![A-Za-z/!])/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n");
