import {
  EMAIL_TEMPLATES,
  type EmailContent,
  FIRM_MAIL_FIELDS,
  FIRM_MAIL_MAX,
  fillEmail,
  firmMailError,
  firmMailHtml,
  firmMailText,
} from "@motivera/shared";
import { Button, Field, Input, Textarea } from "@motivera/ui";
import { Plus } from "@motivera/ui/icons";
import { useRef, useState } from "react";

/** The mail as it will leave: {{…}} filled with the firm, or with sample values. */
export function firmMailContent(
  mail: MailText & { html: string | null },
  firm = {
    name: FIRM_MAIL_FIELDS["{{ad}}"]!.sample,
    firm: FIRM_MAIL_FIELDS["{{firma}}"]!.sample,
  },
): EmailContent {
  const vars = {
    subject: firmMailText(mail.subject, firm).trim(),
    body: firmMailText(mail.body, firm).trim() || "Metin burada görünür.",
    panelUrl: "https://panel.motivera.app/",
  };
  const plain = fillEmail(EMAIL_TEMPLATES.firm_message, vars);
  return mail.html ? { ...plain, html: firmMailHtml(mail.html, { ...vars, ...firm }) } : plain;
}

export interface MailText {
  subject: string;
  body: string;
}

/** Subject and text of a mail to a firm. `check` returns true when it can be saved or sent. */
export function useMailFields(value: MailText, onChange: (next: MailText) => void) {
  const [errors, setErrors] = useState<Partial<MailText>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  const set = (next: Partial<MailText>) => {
    onChange({ ...value, ...next });
    setErrors((e) => ({
      ...e,
      ...("subject" in next ? { subject: undefined } : { body: undefined }),
    }));
  };

  function check() {
    const next = {
      subject: firmMailError(value.subject, "Konuyu yazın"),
      body: firmMailError(value.body, "Metni yazın"),
    };
    setErrors(next);
    return !next.subject && !next.body;
  }
  function insert(field: string) {
    const el = box.current!;
    const at = el.selectionStart;
    const body = value.body.slice(0, at) + field + value.body.slice(el.selectionEnd);
    if (body.length > FIRM_MAIL_MAX.body) return;
    set({ body });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + field.length, at + field.length);
    });
  }

  const fields = (
    <>
      <Field label="Konu" error={errors.subject}>
        {(p) => (
          <Input
            {...p}
            maxLength={FIRM_MAIL_MAX.subject}
            value={value.subject}
            onChange={(e) => set({ subject: e.target.value })}
          />
        )}
      </Field>
      <div className="flex flex-col gap-2.5">
        <Field
          label="Metin"
          error={errors.body}
          hint="Hizmetle ilgili bilgi verin. Reklam ve kampanya yazmayın, bunlar için ayrı izin gerekir."
        >
          {(p) => (
            <Textarea
              {...p}
              ref={box}
              rows={10}
              maxLength={FIRM_MAIL_MAX.body}
              value={value.body}
              onChange={(e) => set({ body: e.target.value })}
            />
          )}
        </Field>
        <div role="group" aria-label="Metne alan ekle" className="flex flex-wrap gap-2">
          {Object.entries(FIRM_MAIL_FIELDS).map(([field, f]) => (
            <Button
              key={field}
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => insert(field)}
            >
              <Plus />
              {f.label}
            </Button>
          ))}
        </div>
      </div>
    </>
  );
  return { fields, check };
}
