/** "@name" in a chat message: whom to offer while typing, and whom a sent text mentions. */

export interface Mentionable {
  id: string;
  name: string;
}
export const ALL = "all";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const lower = (s: string) => s.toLocaleLowerCase("tr");

/** The "@…" being typed just before the caret, with where its "@" stands. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const at = /(?:^|\s)@([^@\n]{0,30})$/.exec(text.slice(0, caret));
  return at ? { start: caret - at[1]!.length - 1, query: at[1]! } : null;
}

/** People whose name, or one word of it, starts with what was typed. */
export function mentionMatches<T extends Mentionable>(people: T[], query: string): T[] {
  const q = lower(query);
  return people.filter((p) => {
    const name = lower(p.name);
    return name.startsWith(q) || name.split(" ").some((w) => w.startsWith(q));
  });
}

/** `picked` decides between people of the same name; `all` is the word for everybody. */
export function mentionIds(
  body: string,
  people: Mentionable[],
  picked: ReadonlySet<string>,
  all?: string,
): string[] {
  const text = lower(body);
  // No letter may follow: "@tous" is not in "@Toussaint", nor "Ali Demir" in "@Ali Demirci".
  const has = (name: string) => new RegExp(`@${escape(lower(name))}(?!\\p{L})`, "u").test(text);
  if (all && has(all)) return people.map((p) => p.id);
  return people
    .filter((p) => {
      if (!has(p.name)) return false;
      const same = people.filter((o) => o.name === p.name);
      return picked.has(p.id) || !same.some((o) => picked.has(o.id));
    })
    .map((p) => p.id);
}

/** The text cut into plain and mentioned parts, longest name first. */
export function mentionParts(text: string, names: string[]): { text: string; mention: boolean }[] {
  if (names.length === 0) return [{ text, mention: false }];
  const escaped = [...names].sort((a, b) => b.length - a.length).map(escape);
  return text
    .split(new RegExp(`(@(?:${escaped.join("|")})(?!\\p{L}))`, "giu"))
    .map((part, i) => ({ text: part, mention: i % 2 === 1 }))
    .filter((p) => p.text);
}
