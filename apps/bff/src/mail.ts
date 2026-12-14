import { type EmailTemplateKey, type EmailVars, renderEmail } from "@motivera/shared";

export type SendMail = <K extends EmailTemplateKey>(
  to: string,
  key: K,
  vars: EmailVars<K>,
) => Promise<void>;

const FROM = "Motivera <no-reply@motivera.app>";

/** Resend REST API; null when RESEND_API_KEY is missing (e-mails are then skipped). */
export function createMailer(apiKey: string | undefined): SendMail | null {
  if (!apiKey) return null;
  return async (to, key, vars) => {
    const { subject, html, text } = renderEmail(key, vars);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
    });
    // Never log the recipient (CLAUDE.md rule 10).
    if (!res.ok) throw new Error(`resend ${key}: HTTP ${res.status}`);
  };
}
