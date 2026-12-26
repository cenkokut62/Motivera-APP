import { t } from "@motivera/ui/i18n";
import type { JSONContent } from "@tiptap/react";
import type { Content, TDocumentDefinitions, TableCell } from "pdfmake/interfaces";
import bold from "../assets/plex/IBMPlexSans-Bold.woff?url";
import boldItalic from "../assets/plex/IBMPlexSans-BoldItalic.woff?url";
import italic from "../assets/plex/IBMPlexSans-Italic.woff?url";
import regular from "../assets/plex/IBMPlexSans-Regular.woff?url";

// The editor's content becomes the PDF people read (doc §10). Every node the editor allows has a case here;
// document-pdf.test.ts checks them.

/** What the panel keeps next to the PDF so the next version starts from the text. */
export interface DocSource {
  v: 1;
  letterhead: boolean;
  doc: JSONContent;
}

export interface PdfInfo {
  title: string;
  firm: string;
  /** PNG or JPEG data URL. */
  logo?: string | undefined;
  letterhead: boolean;
  date: string;
}

// A4 in points; paper has its own ink, not the theme's.
const MARGIN = 56;
const WIDTH = 595.28 - 2 * MARGIN;
const MAX_IMAGE_HEIGHT = 620;
const INK = "#1c1c1f";
const MUTED = "#66666e";
const LINE = "#d6d6dc";
const HEAD = "#f3f3f5";
const HEADINGS: Record<number, { fontSize: number; margin: [number, number, number, number] }> = {
  1: { fontSize: 16, margin: [0, 14, 0, 6] },
  2: { fontSize: 13, margin: [0, 12, 0, 5] },
  3: { fontSize: 11, margin: [0, 9, 0, 4] },
};

type Block = Content & object;

function inline(nodes: JSONContent[] = []): Content {
  const runs = nodes.map((n) => {
    if (n.type === "hardBreak") return { text: "\n" };
    const marks = new Map((n.marks ?? []).map((m) => [m.type, m.attrs]));
    const href = marks.get("link")?.href as string | undefined;
    const decoration = [
      ...(marks.has("underline") || href ? ["underline" as const] : []),
      ...(marks.has("strike") ? ["lineThrough" as const] : []),
    ];
    return {
      text: n.text ?? "",
      ...(marks.has("bold") && { bold: true }),
      ...(marks.has("italic") && { italics: true }),
      ...(decoration.length && { decoration }),
      ...(href && { link: href }),
    };
  });
  // An empty line keeps its height.
  return runs.length ? runs : " ";
}

const align = (n: JSONContent) => (n.attrs?.textAlign as "left" | undefined) ?? "left";

function table(node: JSONContent, width: number): Block {
  const rows = node.content ?? [];
  const columns = Math.max(
    1,
    ...rows.map((r) =>
      (r.content ?? []).reduce((n, c) => n + ((c.attrs?.colspan as number) ?? 1), 0),
    ),
  );
  // A merged cell covers its neighbours; pdfmake wants an empty cell in each covered place.
  const body: (TableCell | undefined)[][] = rows.map(() => Array(columns).fill(undefined));
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of row.content ?? []) {
      while (x < columns && body[y]![x] !== undefined) x++;
      if (x >= columns) break;
      const colSpan = Math.min((cell.attrs?.colspan as number) ?? 1, columns - x);
      const rowSpan = Math.min((cell.attrs?.rowspan as number) ?? 1, rows.length - y);
      for (let dy = 0; dy < rowSpan; dy++)
        for (let dx = 0; dx < colSpan; dx++) body[y + dy]![x + dx] = {};
      body[y]![x] = {
        stack: blocks(cell.content, (width / columns) * colSpan - 14, true),
        colSpan,
        rowSpan,
        ...(cell.type === "tableHeader" && { bold: true, fillColor: HEAD }),
      };
      x += colSpan;
    }
  });
  const heads = rows.findIndex((r) => (r.content ?? []).some((c) => c.type !== "tableHeader"));
  return {
    margin: [0, 4, 0, 12],
    table: {
      // Repeats on the next page; a table of nothing but headings has none.
      headerRows: Math.max(0, heads),
      widths: Array(columns).fill("*"),
      body: body.map((r) => r.map((c) => c ?? "")),
    },
    layout: {
      hLineWidth: () => 0.6,
      vLineWidth: () => 0.6,
      hLineColor: () => LINE,
      vLineColor: () => LINE,
      paddingLeft: () => 7,
      paddingRight: () => 7,
      paddingTop: () => 5,
      paddingBottom: () => 5,
    },
  };
}

function block(node: JSONContent, width: number, tight: boolean): Block | null {
  switch (node.type) {
    case "paragraph":
      return {
        text: inline(node.content),
        alignment: align(node),
        margin: [0, 0, 0, tight ? 2 : 8],
      };
    case "heading": {
      const level = (node.attrs?.level as number) ?? 1;
      return {
        text: inline(node.content),
        bold: true,
        alignment: align(node),
        headlineLevel: level,
        ...(HEADINGS[level] ?? HEADINGS[3]!),
      };
    }
    case "bulletList":
    case "orderedList": {
      const items = (node.content ?? []).map((li) => ({
        stack: blocks(li.content, width - 18, true),
      }));
      const margin: [number, number, number, number] = [0, 0, 0, tight ? 2 : 8];
      return node.type === "bulletList"
        ? { ul: items, margin }
        : { ol: items, start: (node.attrs?.start as number) ?? 1, margin };
    }
    case "blockquote":
      return {
        margin: [0, 4, 0, 10],
        color: MUTED,
        table: { widths: ["*"], body: [[{ stack: blocks(node.content, width - 16, true) }]] },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: (i) => (i === 0 ? 2 : 0),
          vLineColor: () => LINE,
          paddingLeft: () => 12,
          paddingRight: () => 0,
        },
      };
    case "horizontalRule":
      return {
        canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.6, lineColor: LINE }],
        margin: [0, 8, 0, 12],
      };
    case "image":
      return {
        image: node.attrs?.src as string,
        fit: [(width * ((node.attrs?.width as number) ?? 100)) / 100, MAX_IMAGE_HEIGHT],
        alignment: (node.attrs?.align as "center") ?? "center",
        margin: [0, 4, 0, 10],
      };
    case "table":
      return table(node, width);
    default:
      return null;
  }
}

function blocks(nodes: JSONContent[] = [], width = WIDTH, tight = false): Block[] {
  const out: Block[] = [];
  let newPage = false;
  for (const n of nodes) {
    if (n.type === "pageBreak") {
      newPage = !tight;
      continue;
    }
    const b = block(n, width, tight);
    if (!b) continue;
    out.push(newPage ? ({ ...b, pageBreak: "before" } as Block) : b);
    newPage = false;
  }
  return out;
}

function letterhead({ firm, logo, date }: PdfInfo): Content[] {
  return [
    {
      columns: [
        logo
          ? { stack: [{ image: logo, fit: [150, 34] }], width: "*" }
          : { text: firm, bold: true, fontSize: 12, width: "*" },
        {
          text: logo ? `${firm}\n${date}` : date,
          alignment: "right",
          fontSize: 8.5,
          color: MUTED,
          width: "auto",
        },
      ],
    },
    {
      canvas: [{ type: "line", x1: 0, y1: 0, x2: WIDTH, y2: 0, lineWidth: 0.6, lineColor: LINE }],
      margin: [0, 10, 0, 22],
    },
  ];
}

export function pdfDefinition(doc: JSONContent, info: PdfInfo): TDocumentDefinitions {
  return {
    pageSize: "A4",
    pageMargins: [MARGIN, MARGIN, MARGIN, 64],
    info: { title: info.title, author: info.firm },
    defaultStyle: { font: t("Plex"), fontSize: 10.5, lineHeight: 1.3, color: INK },
    // A heading never ends a page alone.
    pageBreakBefore: (node, q) =>
      Boolean(node.headlineLevel) &&
      q.getFollowingNodesOnPage().length === 0 &&
      q.getNodesOnNextPage().length > 0,
    footer: (page, pages) => ({
      margin: [MARGIN, 24, MARGIN, 0],
      fontSize: 8,
      color: MUTED,
      columns: [
        { text: info.title, width: "*" },
        { text: `Sayfa ${page} / ${pages}` /* i18n-stored */, alignment: "right", width: "auto" },
      ],
    }),
    content: [
      ...(info.letterhead ? letterhead(info) : []),
      { text: info.title, fontSize: 21, bold: true, lineHeight: 1.15, margin: [0, 0, 0, 14] },
      ...blocks(doc.content),
    ],
  };
}

/** Runs in the browser; the library and the fonts load with the first PDF. */
export async function renderPdf(doc: JSONContent, info: PdfInfo): Promise<Blob> {
  const { default: pdfMake } = await import("pdfmake/build/pdfmake");
  const abs = (url: string) => new URL(url, window.location.href).href;
  pdfMake.setFonts({
    Plex: {
      normal: abs(regular),
      bold: abs(bold),
      italics: abs(italic),
      bolditalics: abs(boldItalic),
    },
  });
  // Pictures are inside the document; nothing but our own fonts is fetched.
  pdfMake.setUrlAccessPolicy((url) => new URL(url).origin === window.location.origin);
  return pdfMake.createPdf(pdfDefinition(doc, info)).getBlob();
}

const MAX_SIDE = 1600;
const KEEP_PNG_BELOW = 500_000;

/** A picture small enough for the document, as PNG (short drawings, logos) or JPEG on white; throws if unreadable. */
export async function pictureDataUrl(file: Blob, maxSide = MAX_SIDE): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if (file.type !== "image/jpeg") {
    const png = canvas.toDataURL("image/png");
    if (png.length < KEEP_PNG_BELOW) return png;
  }
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.86);
}
