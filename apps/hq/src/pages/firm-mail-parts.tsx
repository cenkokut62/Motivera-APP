import { FIRM_MAIL_FIELDS, FIRM_MAIL_MAX, firmMailError, firmMailText } from "@motivera/shared";
import { Button, Field, Input, Textarea } from "@motivera/ui";
import { Plus } from "@motivera/ui/icons";
import { useRef, useState } from "react";

/** How the mail will look; {{…}} filled with the firm, or with sample values. */
export function MailPreview({
  subject,
  body,
  firm,
}: {
  subject: string;
  body: string;
  firm?: { name: string; firm: string };
}) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-background">
        <div className="border-b border-border bg-surface px-4 py-3">
          <p className="text-[0.8125rem] text-foreground-muted">Motivera, no-reply@motivera.app</p>
          <p className="text-sm font-semibold [overflow-wrap:anywhere]">
            {firmMailText(subject, firm).trim() || "Konu"}
          </p>
        </div>
        <div className="flex flex-col gap-4 px-4 py-4">
          <p className="text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">
            {firmMailText(body, firm).trim() || "Metin burada görünür."}
          </p>
          <span
            aria-hidden
            className="self-start rounded-control bg-primary px-4 py-2 text-sm font-semibold text-on-primary"
          >
            Panele git
          </span>
          <p className="text-xs text-foreground-muted">
            Bu adrese gelen yanıtlar okunmaz. Bize panelinizdeki Destek sayfasından yazabilirsiniz.
          </p>
        </div>
      </div>
    </figure>
  );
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
