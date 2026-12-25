import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, rgb } from "pdf-lib";

/** The build copies the two font files beside index.js; from source they come from the package. */
async function font(weight: "400Regular" | "600SemiBold") {
  const file = `IBMPlexSans_${weight}.ttf`;
  return readFile(new URL(`./${file}`, import.meta.url)).catch(() =>
    readFile(
      createRequire(import.meta.url).resolve(`@expo-google-fonts/ibm-plex-sans/${weight}/${file}`),
    ),
  );
}

const WORK_MODES: Record<string, string> = {
  office: "Ofis",
  hybrid: "Hibrit",
  remote: "Uzaktan",
  field: "Saha",
};

export function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Evet" : "Hayır";
  if (typeof value === "number") return value.toLocaleString("tr-TR");
  if (Array.isArray(value)) return value.map((v) => formatValue(key, v)).join(", ");
  if (typeof value === "object") {
    const { from, to } = value as { from?: string; to?: string };
    return `${formatValue(key, from)} – ${formatValue(key, to)}`;
  }
  const text = String(value);
  if (key === "calisma_sekli") return WORK_MODES[text] ?? text;
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return date ? `${date[3]}.${date[2]}.${date[1]}` : text;
}

/** One pass: a value that itself looks like a placeholder stays as written. */
export const fill = (text: string, values: Record<string, unknown>) =>
  text.replace(/\{([a-z0-9_.]+)\}/g, (all, key: string) =>
    Object.hasOwn(values, key) ? formatValue(key, values[key]) : all,
  );

function wrap(text: string, f: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  const fits = (s: string) => f.widthOfTextAtSize(s, size) <= width;
  for (const paragraph of text.replace(/\r/g, "").replace(/\t/g, " ").split("\n")) {
    let line = "";
    for (let word of paragraph.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      // A single word wider than the page is cut; halving keeps a long one cheap.
      while (!fits(word)) {
        let low = 1;
        let high = Math.min(word.length, 200);
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          if (fits(word.slice(0, mid))) low = mid;
          else high = mid - 1;
        }
        lines.push(word.slice(0, low));
        word = word.slice(low);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

const PAGE = { width: 595.28, height: 841.89, margin: 64 };

/** An A4 PDF of the firm's own title and text. */
export async function renderDocument(
  title: string,
  text: string,
  values: Record<string, unknown>,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(await font("400Regular"));
  const bold = await pdf.embedFont(await font("600SemiBold"));
  const heading = fill(title, values);
  pdf.setTitle(heading);

  const width = PAGE.width - 2 * PAGE.margin;
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;
  const write = (lines: string[], f: PDFFont, size: number, leading: number) => {
    for (const line of lines) {
      if (y - leading < PAGE.margin) {
        page = pdf.addPage([PAGE.width, PAGE.height]);
        y = PAGE.height - PAGE.margin;
      }
      y -= leading;
      page.drawText(line, { x: PAGE.margin, y, size, font: f, color: rgb(0.02, 0.07, 0.24) });
    }
  };
  write(wrap(heading, bold, 16, width), bold, 16, 22);
  y -= 16;
  write(wrap(fill(text, values), regular, 11, width), regular, 11, 17);
  return pdf.save();
}
