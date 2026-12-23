/** Text as it is compared: "Ayşe IŞIK" and "ayse isik" are the same. */
export const fold = (s: string) =>
  s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

export interface SearchItem {
  /** Unique over all groups. */
  key: string;
  group: string;
  label: string;
  detail?: string;
  /** More words that find it (number, address). */
  keywords?: string;
}

/** " can isik": every word after a space, so " is" finds a word that starts with "is". */
const words = (s: string) =>
  ` ${fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ")}`;

/**
 * Items with a word starting with each word of the query. Best first, inside a group and between groups:
 * the label starts with the query, a word of the label does, then the rest.
 */
export function searchItems<T extends SearchItem>(items: T[], query: string, perGroup = 6): T[] {
  const q = words(query);
  const parts = q.split(" ").filter(Boolean);
  if (!parts.length) return [];
  const groups = new Map<string, { item: T; rank: number }[]>();
  for (const item of items) {
    const label = words(item.label);
    const text = label + words(`${item.detail ?? ""} ${item.keywords ?? ""}`);
    if (!parts.every((w) => text.includes(` ${w}`))) continue;
    const rank = label.startsWith(q) ? 0 : parts.some((w) => label.includes(` ${w}`)) ? 1 : 2;
    const group = groups.get(item.group) ?? [];
    groups.set(item.group, group);
    group.push({ item, rank });
  }
  return [...groups.values()]
    .map((g) => g.sort((a, b) => a.rank - b.rank).slice(0, perGroup))
    .sort((a, b) => a[0]!.rank - b[0]!.rank)
    .flatMap((g) => g.map((x) => x.item));
}
