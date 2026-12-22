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
  w.print();
  return true;
}

/** QR label sheet: the QR holds the zimmet number only (no personal data), the text below repeats it. */
export async function printLabels(firm: string, items: { tag: string; name: string }[]) {
  const cells = await Promise.all(
    items.map(async (a) => {
      const svg = await QRCode.toString(a.tag, { type: "svg", margin: 0, width: 96 });
      return `<div class="l">${svg}<div><b>${esc(a.tag)}</b><br>${esc(a.name)}<br><small>${esc(firm)}</small></div></div>`;
    }),
  );
  return printHtml(
    "Zimmet etiketleri",
    ".g{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.l{display:flex;gap:10px;align-items:center;border:1px dashed #999;padding:8px;break-inside:avoid}.l svg{width:96px;height:96px;flex:none}",
    `<div class="g">${cells.join("")}</div>`,
  );
}

export interface Handover {
  firm: string;
  person: string;
  tag: string;
  name: string;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  note: string | null;
}
const dt = (iso: string) => new Date(iso).toLocaleDateString("tr-TR");

/** Handover record for one assignment: prints (or saves as PDF from the print dialog). */
export function printHandover(h: Handover) {
  const row = (k: string, v: string) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`;
  return printHtml(
    "Zimmet teslim tutanağı",
    "h1{font-size:20px}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #999;padding:8px;text-align:left}th{width:30%;background:#f3f1ff}.s{display:flex;gap:48px;margin-top:64px}.s div{flex:1;border-top:1px solid #333;padding-top:6px}",
    `<h1>Zimmet teslim tutanağı</h1><p>${esc(h.firm)}</p><table>${row("Teslim alan", h.person)}${row("Zimmet no", h.tag)}${row("Eşya", h.name)}${row("Seri no", h.serial_no ?? "—")}${row("Teslim tarihi", dt(h.assigned_at))}${row("Not", h.note ?? "—")}${row("Uygulamada teslim onayı", h.confirmed_at ? dt(h.confirmed_at) : "Henüz onaylanmadı")}</table><p>Yukarıda belirtilen eşyayı sağlam ve eksiksiz teslim aldım.</p><div class="s"><div>Teslim alan</div><div>Teslim eden</div></div>`,
  );
}
