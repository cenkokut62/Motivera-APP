import { serverText } from "@motivera/shared";
import { Hono } from "hono";
import { pageLang, word } from "./approval-texts";

export interface ApprovalLinkView {
  state: "open" | "closed";
  flowName: string;
  subjectName: string | null;
  approverName: string | null;
  fields: { label: string; value: unknown }[];
}

export interface ApprovalLinkBackend {
  /** null: unknown link. */
  show(token: string): Promise<ApprovalLinkView | null>;
  /** Throws { code: "forbidden" } for an unknown or expired link, { message } (Turkish) for engine refusals. */
  decide(token: string, approve: boolean, comment: string): Promise<void>;
}

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const FILE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

const day = (iso: unknown) => String(iso).split("-").reverse().join(".");
const money = (lang: string, n: unknown, currency = "TRY") =>
  `${Number(n).toLocaleString(lang === "tr" ? "tr-TR" : lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency === "TRY" ? "TL" : currency}`;

/** A form value as plain text, one line per expense receipt; the caller escapes it. */
export function show(v: unknown, lang = "tr"): string {
  if (v === true) return word(lang, "Onaylandı");
  if (typeof v === "string" && FILE_PATH.test(v))
    return word(lang, "Ek dosya var (panelde açılır)");
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.from && o.to) return o.from === o.to ? day(o.from) : `${day(o.from)} – ${day(o.to)}`;
    if (Array.isArray(o.items) && "total" in o)
      return [
        ...(o.items as Record<string, unknown>[]).map((l) =>
          [
            l.category,
            day(l.date),
            l.currency === "TRY"
              ? money(lang, l.total)
              : `${money(lang, l.total)} (${money(lang, l.amount, String(l.currency))})`,
            l.over && word(lang, "limit üstü"),
            l.note,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
        `${word(lang, "Toplam")}: ${money(lang, o.total)}`,
      ].join("\n");
    return JSON.stringify(v);
  }
  return String(v);
}

const STYLE = `body{font:16px/1.5 system-ui,sans-serif;color:#06123c;background:#f6f4fc;margin:0;padding:24px}
main{max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:24px}
h1{font-size:20px;margin:0 0 4px}p{margin:0 0 12px}dl{margin:16px 0}dt{font-size:13px;color:#555}dd{margin:0 0 10px;white-space:pre-line;overflow-wrap:anywhere}
textarea{width:100%;box-sizing:border-box;min-height:72px;font:inherit;padding:8px;border:1px solid #bbb;border-radius:8px}
button{font:inherit;font-weight:600;border:0;border-radius:8px;padding:12px 20px;cursor:pointer;margin:8px 8px 0 0}
.ok{background:#6956e5;color:#fff}.no{background:#fff;color:#06123c;border:1px solid #06123c}`;

function page(lang: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Motivera · ${word(lang, "Onay")}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
}

const closed = (lang: string) =>
  page(
    lang,
    `<h1>${word(lang, "Bu bağlantı artık geçerli değil")}</h1><p>${word(lang, "Karar verilmiş, süresi dolmuş ya da bu iş artık onay beklemiyor olabilir. Bekleyen onaylarınızı Motivera panelindeki Onay kutusunda görebilirsiniz.")}</p>`,
  );

/** Public approval page opened from the approval e-mail: GET shows it, only POST decides (scanners only GET). */
export function approvalLinkRoutes(backend: ApprovalLinkBackend | null) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    c.header("x-robots-tag", "noindex");
    // The page runs no script and loads nothing; only its own form posts, and nobody may frame it.
    c.header(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
  });
  app.get("/:token", async (c) => {
    const lang = pageLang(c.req.query("lang"));
    if (!backend) return c.html(closed(lang), 503);
    const v = await backend.show(c.req.param("token"));
    if (!v || v.state === "closed") return c.html(closed(lang), 404);
    const rows = v.fields
      .map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(show(f.value, lang))}</dd>`)
      .join("");
    return c.html(
      page(
        lang,
        `<h1>${esc(v.flowName)}</h1>
<p>${word(lang, "{who} için kararınızı bekliyor").replace("{who}", () => esc(v.subjectName ?? word(lang, "Bir çalışan")))}${v.approverName ? `, ${esc(v.approverName)}` : ""}.</p>
<dl>${rows}</dl>
<form method="post"><label for="c">${word(lang, "Açıklama (isteğe bağlı)")}</label>
<textarea id="c" name="comment" maxlength="500"></textarea>
<button class="ok" name="decision" value="approve">${word(lang, "Onayla")}</button>
<button class="no" name="decision" value="reject">${word(lang, "Reddet")}</button></form>`,
      ),
    );
  });
  app.post("/:token", async (c) => {
    const lang = pageLang(c.req.query("lang"));
    if (!backend) return c.html(closed(lang), 503);
    const form = await c.req.parseBody();
    const decision = form.decision;
    if (decision !== "approve" && decision !== "reject") return c.html(closed(lang), 400);
    const comment = typeof form.comment === "string" ? form.comment.slice(0, 500) : "";
    try {
      await backend.decide(c.req.param("token"), decision === "approve", comment);
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (e.code === "forbidden") return c.html(closed(lang), 404);
      return c.html(
        page(
          lang,
          `<h1>${word(lang, "Karar verilemedi")}</h1><p>${esc(e.message ? serverText(e.message, lang) : word(lang, "Bir sorun oluştu"))}</p>`,
        ),
        409,
      );
    }
    return c.html(
      page(
        lang,
        `<h1>${word(lang, decision === "approve" ? "Onayladınız" : "Reddettiniz")}</h1><p>${word(lang, "Kararınız kaydedildi. Bu sayfayı kapatabilirsiniz.")}</p>`,
      ),
    );
  });
  return app;
}
