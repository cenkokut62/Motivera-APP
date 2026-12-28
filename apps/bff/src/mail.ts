import {
  type EmailContent,
  type EmailTemplateKey,
  type EmailVars,
  emailProblems,
  renderEmail,
} from "@motivera/shared";
import { translatedContent, translatedValue } from "./mail-texts";

export interface MailOptions {
  /** This text instead of the saved one (HQ's test mail). */
  content?: EmailContent;
  /** A finished page instead of the html part (a designed firm_message). */
  html?: string;
  /** Resend sends one mail per key within 24 hours, so a retried hook does not send twice. */
  idempotencyKey?: string;
  /** The firm's logo, shown at the top; it travels inside the mail, so the logo bucket stays private. */
  logo?: MailLogo;
  /** Files sent along (an invoice); content is base64. */
  attachments?: MailLogo[];
  /** Read the language of this address instead (a new address has no profile yet). */
  localeOf?: string;
  /** The language, when the caller knows it (a deleted account has no profile left). */
  lang?: string;
}

export interface MailLogo {
  /** base64 */
  content: string;
  filename: string;
}

export type SendMail = <K extends EmailTemplateKey>(
  to: string,
  key: K,
  vars: EmailVars<K>,
  options?: MailOptions,
) => Promise<void>;

/** The text HQ saved for a system e-mail; null: the default is in use. */
export type LoadTemplate = (key: EmailTemplateKey) => Promise<EmailContent | null>;

const FROM = "Motivera <no-reply@motivera.app>";

/** HQ's text when there is a usable one. A mail must leave even when the database or the text is broken. */
async function savedText(load: LoadTemplate, key: EmailTemplateKey) {
  try {
    const content = await load(key);
    if (!content || !emailProblems(key, content).length) return content ?? undefined;
    console.error("email_template_invalid", key);
  } catch (err) {
    console.error("email_template_load_failed", key, (err as Error).message);
  }
}

const LOGO =
  '<div style="text-align:center;padding:16px 0"><img src="cid:firm-logo" alt="" height="40"></div>';

/** Puts the logo above the page: right after <body>, or first when the text has no body tag. */
const withLogo = (html: string) =>
  /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (tag) => tag + LOGO) : LOGO + html;

/** Resend REST API; null when RESEND_API_KEY is missing (e-mails are then skipped). */
/** The language the owner of an address chose; null or a failure reads as Turkish. */
export type LoadLocale = (email: string) => Promise<string | null>;

export function createMailer(
  apiKey: string | undefined,
  load: LoadTemplate,
  localeOf: LoadLocale = async () => null,
): SendMail | null {
  if (!apiKey) return null;
  return async (
    to,
    key,
    vars,
    { content, html: page, idempotencyKey, logo, attachments, ...rest } = {},
  ) => {
    const lang = content
      ? null
      : (rest.lang ?? (await localeOf(rest.localeOf ?? to).catch(() => null)));
    const translated = translatedContent(key, lang);
    const values = translated
      ? (Object.fromEntries(
          Object.entries(vars as Record<string, string>).map(([k, v]) => [
            k,
            translatedValue(k, v, lang!),
          ]),
        ) as typeof vars)
      : vars;
    const { subject, html, text } = renderEmail(
      key,
      values,
      content ?? translated ?? (await savedText(load, key)),
    );
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: FROM,
        to: [to],
        subject,
        html: logo ? withLogo(page ?? html) : (page ?? html),
        text,
        ...((logo || attachments) && {
          attachments: [
            ...(logo ? [{ ...logo, content_id: "firm-logo" }] : []),
            ...(attachments ?? []),
          ],
        }),
      }),
    });
    // Never log the recipient (CLAUDE.md rule 10).
    if (!res.ok) throw new Error(`resend ${key}: HTTP ${res.status}`);
  };
}
