import type { FirmMailTemplate } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  IconTile,
  OverviewSkeleton,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { ClipboardList, Mail, Send, Zap } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useState } from "react";
import { useAddressAction, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { useFirmTemplates } from "./firm-email-templates";
import { EmailPreview } from "./email-preview";
import { type MailText, firmMailContent, useMailFields } from "./firm-mail-parts";
import type { Tenant } from "./tenants";

interface SentMail {
  id: string;
  /** Template it came from; null: written by hand. */
  title: string | null;
  subject: string;
  body: string;
  source: "staff" | "setup" | "automation";
  by: string | null;
  rule: string | null;
  at: string;
  status: "pending" | "sent" | "failed";
  /** It went with a design; the page is loaded when the mail is opened. */
  designed: boolean;
}
interface Mails {
  /** The owner as {{ad}} says it. */
  name: string;
  mails: SentMail[];
}

const BLANK = "blank";
const ICON = { staff: Mail, setup: ClipboardList, automation: Zap };
const STATUS = {
  pending: { label: "Sırada", tone: "neutral" },
  sent: { label: "Gönderildi", tone: "success" },
  failed: { label: "Gönderilemedi", tone: "danger" },
} as const;
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

const from = (m: SentMail) =>
  m.source === "automation"
    ? `"${m.rule}" kuralı`
    : m.source === "setup"
      ? "Otomatik kurulum hatırlatması"
      : (m.by ?? "Eski kullanıcı");

/** ?bolum=iletisim — what HQ wrote to the owner of the firm, and a new mail. */
export function TenantMail({ tenant }: { tenant: Tenant }) {
  const { permissions, revision, refresh } = useHq();
  const canSend = permissions.has("hq.tenants.mail") && Boolean(tenant.ownerEmail);
  const { templates } = useFirmTemplates(canSend);
  const [data, setData] = useState<Mails>();
  const [failed, setFailed] = useState(false);
  const [writing, setWriting] = useState<{ start: string } | null>(null);
  const [open, setOpen] = useState<SentMail | null>(null);
  useAddressAction("eposta", () => canSend && setWriting({ start: BLANK }));
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_firm_mails", { p_tenant_id: tenant.id }).then((res) => {
      if (cancelled) return;
      setFailed(Boolean(res.error));
      if (!res.error) setData(res.data as Mails);
    });
    return () => {
      cancelled = true;
    };
  }, [tenant.id, revision]);

  if (!data)
    return failed ? (
      <Alert title="E-postalar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
    ) : (
      <OverviewSkeleton />
    );
  const setupLeft = tenant.setupTotal - tenant.setupDone;
  const reminder = setupLeft > 0 && templates?.find((t) => t.system_key === "setup_reminder");
  const write = canSend && templates && (
    <>
      {reminder && (
        <Button size="sm" variant="secondary" onClick={() => setWriting({ start: reminder.id })}>
          <ClipboardList />
          Kurulumu hatırlat
        </Button>
      )}
      <Button size="sm" onClick={() => setWriting({ start: BLANK })}>
        <Send />
        E-posta yaz
      </Button>
    </>
  );
  return (
    <>
      <Block
        title="Firma sahibine e-postalar"
        note={
          tenant.ownerEmail
            ? `${tenant.ownerEmail} adresine HQ'dan giden e-postalar. Deneme, ödeme ve kilit hatırlatmaları burada görünmez.`
            : "Firma sahibinin e-posta adresi yok."
        }
        icon={Mail}
        action={data.mails.length > 0 && write}
      >
        {data.mails.length === 0 ? (
          <EmptyState
            illustration="inbox"
            title="Henüz e-posta gönderilmedi"
            description="Gönderdiğiniz her e-posta metniyle birlikte burada kalır."
            action={write && <span className="flex flex-wrap justify-center gap-2">{write}</span>}
          />
        ) : (
          <Rows>
            {data.mails.map((m) => (
              <Row
                key={m.id}
                lead={
                  <IconTile
                    icon={ICON[m.source]}
                    size="md"
                    tone={m.status === "failed" ? "danger" : "neutral"}
                  />
                }
                title={m.subject}
                detail={`${from(m)}, ${dateTimeFmt.format(new Date(m.at))}`}
              >
                <Badge tone={STATUS[m.status].tone} dot>
                  {STATUS[m.status].label}
                </Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`${m.subject}: metni göster`}
                  onClick={() => setOpen(m)}
                >
                  Metni göster
                </Button>
              </Row>
            ))}
          </Rows>
        )}
      </Block>
      {writing && templates && (
        <Compose
          title={`${tenant.name} sahibine e-posta`}
          description={`${tenant.ownerEmail} adresine gider.`}
          firm={{ name: data.name, firm: tenant.name }}
          send={(key, template, text) =>
            supabase.rpc("hq_send_firm_mail", {
              p_key: key,
              p_tenant_id: tenant.id,
              p_template_id: template,
              p_subject: text.subject,
              p_body: text.body,
            })
          }
          // A finished setup needs no reminder; the database refuses it too.
          templates={templates.filter((t) => t.system_key !== "setup_reminder" || setupLeft > 0)}
          start={writing.start}
          onClose={(sent) => {
            setWriting(null);
            if (sent) refresh();
          }}
        />
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <DialogContent
            icon={ICON[open.source]}
            title={open.title ?? "Elle yazılan e-posta"}
            description={`${from(open)}, ${dateTimeFmt.format(new Date(open.at))}`}
            className="sm:max-w-3xl"
          >
            <SentMailView tenantId={tenant.id} mail={open} />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/** What went out, with the design it had then. */
function SentMailView({ tenantId, mail }: { tenantId: string; mail: SentMail }) {
  const [page, setPage] = useState<{ html: string | null; name: string; firm: string }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!mail.designed) return;
    let live = true;
    void supabase
      .rpc("hq_firm_mail_html", { p_tenant_id: tenantId, p_id: mail.id })
      .then(({ data, error }) => {
        if (!live) return;
        if (error || !data) setFailed(true);
        else setPage(data as typeof page);
      });
    return () => {
      live = false;
    };
  }, [tenantId, mail]);
  if (mail.designed && !page && !failed)
    return (
      <p role="status" className="text-sm text-foreground-muted">
        Yükleniyor…
      </p>
    );
  return (
    <>
      {failed && <Alert>Tasarım yüklenemedi, yalnızca metin gösteriliyor.</Alert>}
      <EmailPreview
        content={firmMailContent(
          { subject: mail.subject, body: mail.body, html: page?.html ?? null },
          page,
        )}
        className="h-[28rem]"
      />
    </>
  );
}

const textOf = (t: FirmMailTemplate | undefined): MailText => ({
  subject: t?.subject ?? "",
  body: t?.body ?? "",
});

/** Window for a mail to one owner or to many. */
export function Compose({
  title,
  description,
  note,
  ask,
  firm,
  send: deliver,
  templates,
  start = BLANK,
  onClose,
}: {
  title: string;
  description: string;
  note?: string;
  /** Question before a mail to many goes out. */
  ask?: string;
  /** Fills the preview; without it sample values do. */
  firm?: { name: string; firm: string };
  send: (
    key: string,
    template: string | null,
    text: MailText,
  ) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  templates: FirmMailTemplate[];
  start?: string;
  onClose: (sent: boolean) => void;
}) {
  // One key per window: a second click or a retry never sends twice.
  const [key] = useState(() => crypto.randomUUID());
  const [chosen, setChosen] = useState(start);
  const [text, setText] = useState(() => textOf(templates.find((t) => t.id === start)));
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { fields, check } = useMailFields(text, setText);
  const template = templates.find((t) => t.id === chosen);

  const [asking, setAsking] = useState(false);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !check()) return;
    if (ask) setAsking(true);
    else void send();
  }
  async function send() {
    setBusy(true);
    setAlert(undefined);
    const { data, error } = await deliver(key, chosen === BLANK ? null : chosen, text);
    setBusy(false);
    setAsking(false);
    if (error)
      return setAlert(
        error.code === "55000"
          ? "Firma kurulumu tamamladı, hatırlatma gerekmiyor."
          : error.code === "42501"
            ? "Firmaya e-posta gönderme yetkiniz yok."
            : "E-posta gönderilemedi, yeniden deneyin.",
      );
    const many = data as { sent: number; skipped: number } | null;
    if (many?.sent === 0)
      return setAlert("Kimseye gönderilmedi: seçilen firmaların bu e-postaya ihtiyacı yok.");
    toast.success(
      many
        ? `${many.sent} firmaya e-posta sıraya alındı${many.skipped ? `, ${many.skipped} firma atlandı` : ""}`
        : "E-posta sıraya alındı, bir dakika içinde gider",
    );
    onClose(true);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={Send}
        title={title}
        description={description}
        className="sm:max-w-5xl"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button type="submit" form="firm-mail" disabled={busy}>
              {busy ? "Gönderiliyor…" : "E-postayı gönder"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <div className="grid items-start gap-6 md:grid-cols-2">
          <form id="firm-mail" noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
            <Field
              label="Şablon"
              hint="Metni göndermeden önce değiştirebilirsiniz. Tasarım şablondan gelir."
            >
              {(p) => (
                <Select
                  value={chosen}
                  onValueChange={(v) => {
                    setChosen(v);
                    setText(textOf(templates.find((t) => t.id === v)));
                  }}
                >
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BLANK}>Şablonsuz, boş metin</SelectItem>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            {fields}
          </form>
          <div className="flex min-w-0 flex-col gap-2">
            <EmailPreview
              content={firmMailContent({ ...text, html: template?.html ?? null }, firm)}
              className="h-[26rem]"
            />
            {note && <p className="text-[0.8125rem] text-foreground-muted">{note}</p>}
          </div>
        </div>
        <ConfirmDialog
          icon={<Send />}
          open={asking}
          onOpenChange={(o) => !o && !busy && setAsking(false)}
          title={ask ?? ""}
          description={text.subject}
          points={[
            "Her firmanın sahibine ayrı e-posta gider.",
            "Gönderilen e-posta geri alınamaz.",
          ]}
          confirmLabel="E-postaları gönder"
          tone="primary"
          busy={busy}
          onConfirm={() => void send()}
        />
      </DialogContent>
    </Dialog>
  );
}
