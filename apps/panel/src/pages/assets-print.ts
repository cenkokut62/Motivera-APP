import { t } from "@motivera/ui/i18n";
import QRCode from "qrcode";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Opens a plain print window (no app code in it) and prints; every value goes through esc. */
function printHtml(title: string, css: string, body: string) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(
    `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#06123C}${css}</style></head><body>${body}</body></html>`,
  );
  w.document.close();
  w.focus();
  // A picture that is still loading would print as an empty box.
  const img = w.document.querySelector("img");
  if (img && !img.complete) img.onload = img.onerror = () => w.print();
  else w.print();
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

export interface Handover {
  firm: string;
  /** Signed URL of the firm logo. */
  logo?: string;
  person: string;
  tag: string;
  name: string;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  note: string | null;
}
/** The handover record is a legal document kept with the person, so it is always Turkish. */
export const RECORD_LOCALE = "tr-TR";
const dt = (iso: string) => new Date(iso).toLocaleDateString(RECORD_LOCALE);

const handoverRows = (h: Handover): [string, string][] => [
  ["Teslim alan", h.person], // i18n-stored
  ["Zimmet no", h.tag], // i18n-stored
  ["Eşya", h.name], // i18n-stored
  ["Seri no", h.serial_no ?? "—"], // i18n-stored
  ["Teslim tarihi", dt(h.assigned_at)], // i18n-stored
  ["Not", h.note ?? "—"], // i18n-stored
];

/** Handover record for one assignment: prints (or saves as PDF from the print dialog). */
export function printHandover(h: Handover) {
  const rows = [
    ...handoverRows(h),
    ["Uygulamada teslim onayı", h.confirmed_at ? dt(h.confirmed_at) : "Henüz onaylanmadı"], // i18n-stored
  ].map(([k, v]) => `<tr><th>${k}</th><td>${esc(v!)}</td></tr>`);
  return printHtml(
    "Zimmet teslim tutanağı", // i18n-stored
    "h1{font-size:20px}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #999;padding:8px;text-align:left}th{width:30%;background:#f3f1ff}.s{display:flex;gap:48px;margin-top:64px}.s div{flex:1;border-top:1px solid #333;padding-top:6px}",
    `${h.logo ? `<img alt="" src="${esc(h.logo)}" style="max-height:56px;max-width:220px">` : ""}<h1>Zimmet teslim tutanağı</h1><p>${esc(h.firm)}</p><table>${rows.join("")}</table><p>Yukarıda belirtilen eşyayı sağlam ve eksiksiz teslim aldım.</p><div class="s"><div>Teslim alan</div><div>Teslim eden</div></div>`, // i18n-stored
  );
}

/** Words of `text` in lines no wider than `max`; a longer single word is cut. */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const line = `${lines.at(-1)} ${word}`.trim();
    if (width(line) <= max) {
      lines[lines.length - 1] = line;
      continue;
    }
    if (lines.at(-1)) lines.push("");
    for (const ch of word) {
      if (width(lines.at(-1) + ch) > max) lines.push("");
      lines[lines.length - 1] += ch;
    }
  }
  return lines;
}

/** The record of a handover the person confirmed in Motivera, as an A4 PNG for the person's documents. */
export function handoverImage(h: Handover & { confirmed_at: string }): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = 1754;
  const c = canvas.getContext("2d")!;
  const left = 100;
  const split = 420;
  const right = 1140;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = "#000";
  c.textBaseline = "top";
  const font = (px: number, bold = false) =>
    (c.font = `${bold ? "bold " : ""}${px}px system-ui, sans-serif`);
  let y = 100;
  const write = (text: string, x: number, max: number, lineHeight: number) => {
    for (const line of wrapText(text, max, (s) => c.measureText(s).width)) {
      c.fillText(line, x, y);
      y += lineHeight;
    }
  };
  font(42, true);
  write("Zimmet teslim tutanağı", left, right - left, 60); // i18n-stored
  font(28);
  write(h.firm, left, right - left, 40);
  y += 30;
  for (const [k, v] of handoverRows(h)) {
    const top = y;
    y += 16;
    font(26, true);
    c.fillText(k, left + 16, y);
    font(26);
    write(v, split + 16, right - split - 32, 36);
    y += 12;
    c.strokeRect(left, top, split - left, y - top);
    c.strokeRect(split, top, right - split, y - top);
  }
  y += 40;
  const at = new Date(h.confirmed_at).toLocaleString(RECORD_LOCALE, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  });
  write(
    `${h.person}, bu eşyayı teslim aldığını ${at} tarihinde Motivera'da kendi hesabıyla onayladı.`, // i18n-stored
    left,
    right - left,
    38,
  );
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
