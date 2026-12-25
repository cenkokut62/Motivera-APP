// E-mails HQ writes to the owner of a firm (public.firm_email_templates). The database fills the fields in when a
// mail is sent (private.queue_firm_mail). A template may have a design (html): a page whose slots the BFF fills when the
// mail leaves (firmMailHtml), so the preview in HQ and the real mail come from the same code.
import { escapeHtml } from "./email-templates";

export interface FirmMailTemplate {
  id: string;
  title: string;
  subject: string;
  body: string;
  /** The design; null: the plain look of firm_message. */
  html: string | null;
  /** setup_reminder: the system sends it by itself, so it cannot be deleted. */
  system_key: string | null;
}

export const FIRM_MAIL_FIELDS: Record<string, { label: string; sample: string }> = {
  "{{ad}}": { label: "Yetkilinin adı", sample: "Selin" },
  "{{firma}}": { label: "Firma adı", sample: "Ege Gıda" },
};
export const FIRM_MAIL_MAX = { title: 60, subject: 150, body: 4000, html: 50_000 } as const;

/** The text with the values of a firm, or with sample values. */
export const firmMailText = (text: string, firm?: { name: string; firm: string }) =>
  text.replace(
    /\{\{(ad|firma)\}\}/g,
    (f) =>
      (firm ? { "{{ad}}": firm.name, "{{firma}}": firm.firm }[f] : FIRM_MAIL_FIELDS[f]?.sample) ??
      f,
  );

/** What is wrong with a text, in the words of the form; the same rule as private.firm_mail_ok. */
export function firmMailError(text: string, empty: string): string | undefined {
  if (!text.trim()) return empty;
  const rest = text.replace(/\{\{(ad|firma)\}\}/g, "");
  if (rest.includes("{{"))
    return `${/\{\{.*?\}\}/.exec(rest)?.[0] ?? "{{"} bilinen bir alan değil. Aşağıdaki düğmelerle ekleyin.`;
}

/** What may stand in a design; the names are what the editor lists. */
export const FIRM_HTML_FIELDS: Record<string, string> = {
  konu: "Konu",
  metin: "Metin",
  ad: "Yetkilinin adı",
  firma: "Firma adı",
  panel: "Firmanın paneli (bağlantı)",
};
const FIELD = /\{\{(konu|metin|ad|firma|panel)\}\}/g;

/** What keeps a design from being saved, in the words of the editor; the same rules as private.firm_html_ok. */
export function firmHtmlProblems(html: string): string[] {
  const out: string[] = [];
  if (!html.trim()) return ["Tasarım boş olamaz."];
  if (html.length > FIRM_MAIL_MAX.html)
    out.push(
      `Tasarım en fazla ${FIRM_MAIL_MAX.html.toLocaleString("tr-TR")} karakter olabilir. Görselleri dosya olarak gömmeyin, bağlantı verin.`,
    );
  if (!html.includes("{{metin}}"))
    out.push("{{metin}} alanı bulunmalı: yazdığınız metin oraya gelir.");
  const rest = html.replace(FIELD, "");
  if (rest.includes("{{"))
    out.push(`${/\{\{[^{}]*\}\}/.exec(rest)?.[0] ?? "{{"} bilinen bir alan değil.`);
  const tag =
    /<\s*\/?\s*(script|form|input|button|select|textarea|iframe|frame|object|embed|base|link|svg|math)\b/i.exec(
      html,
    );
  if (tag) out.push(`<${tag[1]!.toLowerCase()}> kullanılamaz, e-posta programları göstermez.`);
  if (/<[^>]*[\s/"']on[a-z]+\s*=/i.test(html) || /http-equiv\s*=\s*["']?\s*refresh/i.test(html))
    out.push("Kendiliğinden çalışan kod (onclick, refresh gibi) kullanılamaz.");
  if (BAD_LINK.test(html))
    out.push("Bağlantı ve görsel adresleri https:// ile başlamalı ya da {{panel}} olmalı.");
  return out;
}
const OK_LINK = "https:\\/\\/|mailto:|tel:|#|\\{\\{panel\\}\\}";
const BAD_LINK = new RegExp(`(href|src)\\s*=\\s*(["'](?!${OK_LINK})|(?!["'\\s]|${OK_LINK}))`, "i");

/** The design with its slots filled; every value is escaped, line breaks of the text are kept. */
export function firmMailHtml(
  html: string,
  mail: { subject: string; body: string; name: string; firm: string; panelUrl: string },
) {
  const values: Record<string, string> = {
    konu: mail.subject,
    metin: mail.body,
    ad: mail.name,
    firma: mail.firm,
    panel: mail.panelUrl,
  };
  return html.replace(FIELD, (_, name: string) => escapeHtml(values[name]!));
}
