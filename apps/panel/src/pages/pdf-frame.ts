import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";

// The frame every PDF of a firm is printed in. What it prints is stored in the file, so it stays Turkish.

/** The row of tenant_document_styles. */
export interface DocStyle {
  show_logo: boolean;
  logo_position: "left" | "center" | "right";
  logo_size: "s" | "m" | "l";
  accent: string;
  header_text: string;
  footer_text: string;
  show_details: boolean;
  signatures: boolean;
  page_numbers: boolean;
  confidential: boolean;
  draft_mark: boolean;
  watermark: boolean;
  watermark_strength: "light" | "medium" | "strong";
  important: boolean;
  important_label: "ÖNEMLİ" | "GİZLİ" | "KİŞİYE ÖZEL"; // i18n-stored
  important_modules: string[];
}

export const DEFAULT_STYLE: DocStyle = {
  show_logo: true,
  logo_position: "left",
  logo_size: "m",
  accent: "#06123C",
  header_text: "",
  footer_text: "Bu belge {firma} tarafından {tarih} tarihinde oluşturulmuştur.", // i18n-stored
  show_details: true,
  signatures: false,
  page_numbers: true,
  confidential: false,
  draft_mark: true,
  watermark: false,
  watermark_strength: "medium",
  important: false,
  important_label: "ÖNEMLİ", // i18n-stored
  important_modules: ["documents", "policies"],
};
const OPACITY = { light: 0.04, medium: 0.06, strong: 0.09 };

export interface Frame {
  style: DocStyle;
  /** Lines under the firm's name: address, contact, registry. */
  details: string[];
  firm: string;
  legalName?: string | undefined;
  /** PNG or JPEG data URL. */
  logo?: string | undefined;
  /** "Important document" label, printed on every page of a marked record. */
  label?: string | undefined;
}

export interface FrameInfo {
  title: string;
  date: string;
  letterhead: boolean;
  signers?: string[];
  draft?: boolean;
  /** A wide table: A4 on its side. */
  landscape?: boolean;
}

/** Printed files keep the language of the record. */
export const RECORD_LOCALE = "tr-TR";
const SIDE = 52;
export const FRAME_WIDTH = 595.28 - 2 * SIDE;
const MUTED = "#66666e";
const LINE = "#d6d6dc";
const LOGO = { s: 26, m: 38, l: 54 };
type Margin = [number, number, number, number];

export function framePdf(
  f: Frame,
  info: FrameInfo,
  body: Content[],
): Omit<TDocumentDefinitions, "defaultStyle" | "info"> {
  const s = f.style;
  const width = info.landscape ? 841.89 - 2 * SIDE : FRAME_WIDTH;
  const values: Record<string, string> = { firma: f.firm, belge: info.title, tarih: info.date };
  const fill = (text: string) =>
    text.replace(/\{(firma|belge|tarih)\}/g, (_, key: string) => values[key]!);
  // The footer sits in a fixed margin, so its lines are capped and the margin follows them.
  const footer = fill(s.footer_text).split("\n").filter(Boolean).slice(0, 3);

  const logo: Content = { image: f.logo ?? "", fit: [190, LOGO[s.logo_size]] };
  const hasLogo = s.show_logo && !!f.logo;
  const identity: Content = {
    stack: [
      hasLogo
        ? { text: f.legalName || f.firm, bold: true }
        : // Without a logo the firm's name is the letterhead.
          { text: f.legalName || f.firm, bold: true, fontSize: 14, color: s.accent },
      ...(s.show_details ? f.details : []),
    ],
    fontSize: 7.5,
    color: MUTED,
  };
  // Without a logo the name stands once, at the top of the firm's details.
  const top: Content = !hasLogo
    ? { stack: [identity], alignment: s.logo_position }
    : s.logo_position === "center"
      ? {
          stack: [{ stack: [logo], margin: [0, 0, 0, 8] }, identity],
          alignment: "center",
        }
      : {
          columnGap: 24,
          columns:
            s.logo_position === "left"
              ? [
                  { width: "auto", stack: [logo] },
                  { width: "*", stack: [identity], alignment: "right" },
                ]
              : [
                  { width: "*", stack: [identity] },
                  { width: "auto", stack: [logo] },
                ],
        };
  const head: Content[] = [
    top,
    {
      canvas: [{ type: "rect", x: 0, y: 0, w: width, h: 2.5, color: s.accent }],
      margin: [0, 12, 0, 10],
    },
    {
      columns: [
        { text: fill(s.header_text), color: s.accent, bold: true, fontSize: 9 },
        { text: info.date, alignment: "right", fontSize: 9, color: MUTED },
      ],
      margin: [0, 0, 0, 18],
    },
  ];

  const signers = s.signatures ? (info.signers ?? []) : [];
  const line = Math.min(150, (FRAME_WIDTH - 36 * (signers.length - 1)) / signers.length);
  const tail: Content[] = [
    ...(signers.length
      ? [
          {
            unbreakable: true,
            margin: [0, 34, 0, 0] as Margin,
            columnGap: 36,
            columns: signers.map((name) => ({
              stack: [
                {
                  canvas: [
                    {
                      type: "line" as const,
                      x1: 0,
                      y1: 0,
                      x2: line,
                      y2: 0,
                      lineWidth: 0.8,
                      lineColor: LINE,
                    },
                  ],
                },
                { text: name, bold: true, fontSize: 9, margin: [0, 6, 0, 0] as Margin },
                { text: "Ad Soyad, imza, tarih" /* i18n-stored */, fontSize: 7.5, color: MUTED },
              ],
            })),
          },
        ]
      : []),
    ...(s.confidential
      ? [
          {
            text: "Gizlidir. Bu belge kişisel veri içerir; yetkisiz kişilerle paylaşılamaz." /* i18n-stored */,
            fontSize: 7.5,
            color: MUTED,
            italics: true,
            margin: [0, 18, 0, 0] as Margin,
          },
        ]
      : []),
  ];

  return {
    pageSize: "A4",
    ...(info.landscape && { pageOrientation: "landscape" as const }),
    pageMargins: [SIDE, 52, SIDE, 46 + footer.length * 11],
    ...(s.draft_mark && info.draft
      ? {
          watermark: {
            text: "TASLAK" /* i18n-stored */,
            color: s.accent,
            opacity: 0.07,
            bold: true,
          },
        }
      : {}),
    background: (_page, size) => [
      // The logo behind the text, tilted and faint enough to read through.
      ...(s.watermark && f.logo
        ? [
            {
              svg: `<svg viewBox="0 0 400 400"><image href="${f.logo}" x="50" y="50" width="300" height="300" opacity="${OPACITY[s.watermark_strength]}" transform="rotate(-30 200 200)"/></svg>`,
              width: 400,
              absolutePosition: { x: (size.width - 400) / 2, y: (size.height - 400) / 2 },
            },
          ]
        : []),
      ...(f.label
        ? [
            {
              text: f.label,
              bold: true,
              fontSize: 10,
              color: "#B42318",
              alignment: "right" as const,
              margin: [SIDE, 9, SIDE, 0] as Margin,
            },
          ]
        : []),
    ],
    // A heading never ends a page alone.
    pageBreakBefore: (node, q) =>
      Boolean(node.headlineLevel) &&
      q.getFollowingNodesOnPage().length === 0 &&
      q.getNodesOnNextPage().length > 0,
    header: (page) =>
      page === 1
        ? null
        : {
            columns: [{ text: info.title }, { text: f.firm, alignment: "right" }],
            margin: [SIDE, 22, SIDE, 0],
            fontSize: 8,
            color: MUTED,
          },
    footer: (page, pages) => ({
      margin: [SIDE, 10, SIDE, 0],
      fontSize: 7.5,
      color: MUTED,
      stack: [
        {
          canvas: [
            { type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.6, lineColor: LINE },
          ],
          margin: [0, 0, 0, 6],
        },
        {
          columnGap: 16,
          columns: [
            { width: "*", text: footer.join("\n") },
            ...(s.page_numbers
              ? [
                  {
                    width: "auto" as const,
                    text: `${page} / ${pages}`,
                    color: s.accent,
                    bold: true,
                  },
                ]
              : []),
          ],
        },
      ],
    }),
    content: [
      ...(info.letterhead ? head : []),
      { text: info.title, fontSize: 20, bold: true, lineHeight: 1.15, margin: [0, 0, 0, 14] },
      ...body,
      ...tail,
    ],
  };
}
