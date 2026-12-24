// E-mails HQ writes to the owner of a firm (public.firm_email_templates). The database fills the fields in when a
// mail is sent (private.queue_firm_mail); here they are only shown.

export interface FirmMailTemplate {
  id: string;
  title: string;
  subject: string;
  body: string;
  /** setup_reminder: the system sends it by itself, so it cannot be deleted. */
  system_key: string | null;
}

export const FIRM_MAIL_FIELDS: Record<string, { label: string; sample: string }> = {
  "{{ad}}": { label: "Yetkilinin adı", sample: "Selin" },
  "{{firma}}": { label: "Firma adı", sample: "Ege Gıda" },
};
export const FIRM_MAIL_MAX = { title: 60, subject: 150, body: 4000 } as const;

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
