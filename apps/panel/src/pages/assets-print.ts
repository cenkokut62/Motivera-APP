import { t } from "@motivera/ui/i18n";
import QRCode from "qrcode";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** QR labels are stickers, not documents. Opens a plain print window (no app code in it) and prints; every value goes through esc. */
function printHtml(title: string, css: string, body: string) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(
    `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#06123C}${css}</style></head><body>${body}</body></html>`,
  );
  w.document.close();
  w.focus();
  w.print();
  return true;
}

/** "a4": two columns to cut out; otherwise one label per page of a label printer, in millimetres. */
export type LabelSize = "a4" | { width: number; height: number };

export const LABEL_MM = { width: [25, 150], height: [15, 100] } as const;

export function labelSizeProblem(s: LabelSize): string | null {
  if (s === "a4") return null;
  for (const [k, name] of [
    ["width", t("En", undefined, "size")],
    ["height", t("Boy", undefined, "size")],
  ] as const) {
    const [min, max] = LABEL_MM[k];
    if (!(s[k] >= min && s[k] <= max))
      return t("{name} {min} ile {max} mm arasında olmalı", { name, min, max });
  }
  return null;
}

/** QR and text sizes that fit the label: the QR takes the height, at most 45% of the width. */
export function labelCss(s: LabelSize): string {
  if (s === "a4")
    return ".g{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.l{display:flex;gap:10px;align-items:center;border:1px dashed #999;padding:8px;break-inside:avoid;overflow-wrap:anywhere}.l svg{width:96px;height:96px;flex:none}";
  const qr = Math.min(s.height - 4, s.width * 0.45);
  const font = Math.min(4, Math.max(2, s.height / 10));
  return `@page{size:${s.width}mm ${s.height}mm;margin:0}body{margin:0}.l{box-sizing:border-box;width:${s.width}mm;height:${s.height}mm;padding:2mm;display:flex;gap:2mm;align-items:center;overflow:hidden;break-after:page;font-size:${font}mm;line-height:1.2;overflow-wrap:anywhere}.l:last-child{break-after:auto}.l svg{width:${qr}mm;height:${qr}mm;flex:none}`;
}

/** QR labels: the QR holds the zimmet number only (no personal data), the text next to it repeats it. */
export async function printLabels(
  firm: string,
  items: { tag: string; name: string }[],
  size: LabelSize,
) {
  const cells = await Promise.all(
    items.map(async (a) => {
      const svg = await QRCode.toString(a.tag, { type: "svg", margin: 0, width: 96 });
      return `<div class="l">${svg}<div><b>${esc(a.tag)}</b><br>${esc(a.name)}<br><small>${esc(firm)}</small></div></div>`;
    }),
  );
  return printHtml(
    t("Zimmet etiketleri"),
    labelCss(size),
    `<div class="g">${cells.join("")}</div>`,
  );
}
