/** Placeholders in a template are written as [Label]. The guided form fills them without touching the rest. */
const TOKEN = /\[[^\]\n]+\]/g;

/** Distinct placeholders in order of appearance, without the brackets. */
export function placeholders(text: string): string[] {
  return [...new Set((text.match(TOKEN) ?? []).map((t) => t.slice(1, -1)))];
}

/** A blank the text can do without ("varsa", "Gerekirse"): HR may answer that there is none. */
export const optional = (label: string) => /varsa|Gerekirse/.test(label);

/** Takes the chosen blanks out, with the space before them. */
export function removePlaceholders(text: string, labels: string[]): string {
  return labels.reduce((s, l) => s.replaceAll(` [${l}]`, "").replaceAll(`[${l}]`, ""), text);
}

/** Replace each placeholder that has a non-empty value; the others stay as they are. */
export function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(TOKEN, (t) => {
    const v = values[t.slice(1, -1)]?.trim();
    return v ? v : t;
  });
}

export type Block = { kind: "title" | "heading" | "text"; text: string };

/** The plain text as document blocks: the first line is the title, "1. Name" lines are headings. */
export function toBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const out: Block[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) out.push({ kind: "text", text: buf.join("\n") });
    buf = [];
  };
  lines.forEach((line, i) => {
    if (i === 0 && line.trim()) {
      out.push({ kind: "title", text: line.trim() });
    } else if (/^\d+\.\s+\S/.test(line) && line.length < 90) {
      flush();
      out.push({ kind: "heading", text: line.trim() });
    } else if (!line.trim()) {
      flush();
    } else {
      buf.push(line);
    }
  });
  flush();
  return out;
}
