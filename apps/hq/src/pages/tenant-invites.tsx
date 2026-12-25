import { suggestTenantSlug, tenantInviteSchema } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  IconTile,
  Input,
  Row,
  Rows,
  toast,
} from "@motivera/ui";
import { MailPlus } from "lucide-react";
import { Mail, Send, Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { useFirmRevision, useHq } from "../lib/hq";
import { bffPost, fieldErrors, supabase } from "../lib/supabase";

interface Invite {
  id: string;
  company_name: string;
  slug: string;
  owner_name: string;
  owner_email: string;
  created_at: string;
  expires_at: string;
  by: string | null;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" });

const ERRORS: Record<string, string> = {
  network: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  unauthorized: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  forbidden: "Firma davet etme yetkiniz yok.",
  rate_limited: "Kısa sürede çok fazla davet gönderildi. Biraz sonra tekrar deneyin.",
  not_found: "Bu davet artık yok: kabul edilmiş ya da iptal edilmiş olabilir.",
  slug_taken:
    "Davetin süresi dolduktan sonra panel adresini başka bir firma aldı. Bu daveti iptal edip yeni adresle davet edin.",
};
const FAILED = "Davet gönderilemedi, tekrar deneyin.";
const NOT_SENT = "Davet kaydedildi ama e-posta gönderilemedi. Listeden yeniden gönderin.";

async function post(path: string, body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<{ sent?: boolean; error?: string; fields?: Record<string, string> }>(
    path,
    body,
    data.session?.access_token,
  );
}

/** Firms whose owner has not accepted yet. Nothing on screen when there is none. */
export function OpenInvites() {
  const { permissions, refresh } = useHq();
  const revision = useFirmRevision();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const canManage = permissions.has("hq.tenants.manage");

  useEffect(() => {
    let old = false;
    void supabase.rpc("hq_tenant_invites").then(({ data, error }) => {
      if (old) return;
      setFailed(Boolean(error));
      if (!error) setInvites(data as Invite[]);
    });
    return () => {
      old = true;
    };
  }, [revision]);

  async function resend(i: Invite) {
    setSending(i.id);
    const { data } = await post(`/v1/hq/tenant-invites/${i.id}/resend`, {});
    setSending(null);
    refresh();
    if (data.sent)
      toast.success("Davet yeniden gönderildi", {
        description: `${i.owner_email} · Önceki bağlantı artık çalışmaz.`,
      });
    else if (data.sent === false)
      toast.error("E-posta gönderilemedi", {
        description: "Önceki bağlantı da artık çalışmaz. Biraz sonra yeniden gönderin.",
      });
    else toast.error(ERRORS[data.error ?? ""] ?? FAILED);
  }

  async function cancel() {
    if (!cancelling) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_cancel_tenant_invite", { p_id: cancelling.id });
    setBusy(false);
    if (error) return toast.error("Davet iptal edilemedi, tekrar deneyin.");
    setCancelling(null);
    refresh();
    toast.success(`${cancelling.company_name} daveti iptal edildi`);
  }

  if (failed) return <Alert title="Bekleyen davetler yüklenemedi">Sayfayı yenileyin.</Alert>;
  if (!invites.length) return null;
  return (
    <Block
      title="Bekleyen davetler"
      note="Firma ve 14 günlük deneme, sahibi daveti kabul edince başlar."
      icon={Mail}
    >
      <Rows>
        {invites.map((i) => {
          const expired = new Date(i.expires_at).getTime() <= Date.now();
          return (
            <Row
              key={i.id}
              lead={<IconTile icon={Mail} />}
              title={i.company_name}
              detail={
                <>
                  {i.owner_name}, {i.owner_email}
                  <br />
                  <span className="font-mono text-xs">panel.motivera.app/{i.slug}</span>
                  {i.by && <span className="inline-block">&nbsp;· {i.by} davet etti</span>}
                </>
              }
            >
              <Badge tone={expired ? "warning" : "neutral"}>
                {expired
                  ? "Süresi doldu"
                  : `${dateFmt.format(new Date(i.expires_at))} gününe kadar geçerli`}
              </Badge>
              {canManage && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={sending !== null}
                    aria-label={`${i.company_name} davetini yeniden gönder`}
                    onClick={() => void resend(i)}
                  >
                    <Send />
                    {sending === i.id ? "Gönderiliyor…" : "Yeniden gönder"}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`${i.company_name} davetini iptal et`}
                    onClick={() => setCancelling(i)}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </Row>
          );
        })}
      </Rows>
      <ConfirmDialog
        icon={<Trash2 />}
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={cancelling ? `${cancelling.company_name} daveti iptal edilsin mi?` : ""}
        points={[
          "E-postadaki bağlantı artık çalışmaz.",
          "Ayrılan panel adresi serbest kalır.",
          "Firma sahibine haber gitmez.",
        ]}
        confirmLabel="Daveti iptal et"
        busy={busy}
        onConfirm={cancel}
      />
    </Block>
  );
}

const EMPTY = { companyName: "", slug: "", ownerName: "", ownerEmail: "" };

/** "Firma davet et": the button and its window. */
export function InviteFirm() {
  const { permissions, refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  // The address follows the firm's name until somebody writes one.
  const [ownSlug, setOwnSlug] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!permissions.has("hq.tenants.manage")) return null;

  const set = (next: Partial<typeof EMPTY>) => {
    setForm((f) => ({ ...f, ...next }));
    setErrors((e) => {
      const left = { ...e };
      for (const k of Object.keys(next)) delete left[k];
      return left;
    });
  };
  const input = (key: keyof typeof EMPTY, label: string, props: object = {}, hint?: string) => (
    <Field label={label} hint={hint} error={errors[key]}>
      {(p) => (
        <Input
          {...p}
          {...props}
          autoComplete="off"
          value={form[key]}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  async function submit() {
    const parsed = tenantInviteSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setAlert(null);
    setBusy(true);
    const { status, data } = await post("/v1/hq/tenant-invites", parsed.data);
    setBusy(false);
    if (data.fields) return setErrors(data.fields);
    if (status !== 201) return setAlert(ERRORS[data.error ?? ""] ?? FAILED);
    setOpen(false);
    refresh();
    if (data.sent)
      toast.success(`${parsed.data.companyName} davet edildi`, {
        description: `${parsed.data.ownerEmail} · Bağlantı 7 gün geçerlidir.`,
      });
    else toast.error(NOT_SENT);
  }

  return (
    <>
      <Button
        onClick={() => {
          setForm(EMPTY);
          setOwnSlug(false);
          setErrors({});
          setAlert(null);
          setOpen(true);
        }}
      >
        <MailPlus />
        Firma davet et
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          icon={MailPlus}
          title="Firma davet et"
          description="Firma sahibine e-posta gider. Şifresini ve telefonunu kendisi girer, sözleşmeleri kendisi onaylar. 14 günlük deneme o zaman başlar."
          className="max-w-lg"
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Vazgeç
              </Button>
              <Button form="firm-invite-form" type="submit" disabled={busy}>
                <MailPlus />
                {busy ? "Gönderiliyor…" : "Davet gönder"}
              </Button>
            </>
          }
        >
          <form
            id="firm-invite-form"
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {alert && <Alert>{alert}</Alert>}
            <Field label="Firma adı" error={errors.companyName}>
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  placeholder="Kaya Tekstil A.Ş."
                  value={form.companyName}
                  onChange={(e) => {
                    const companyName = e.target.value;
                    set({
                      companyName,
                      ...(!ownSlug && {
                        slug: companyName.trim() ? suggestTenantSlug(companyName) : "",
                      }),
                    });
                  }}
                />
              )}
            </Field>
            <Field
              label="Panel adresi"
              hint={`panel.motivera.app/${form.slug || "…"} · Davet açık kaldıkça bu firmaya ayrılır.`}
              error={errors.slug}
            >
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono"
                  value={form.slug}
                  onChange={(e) => {
                    setOwnSlug(true);
                    set({ slug: e.target.value.toLowerCase() });
                  }}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {input("ownerName", "Firma sahibinin adı soyadı")}
              {input("ownerEmail", "Firma sahibinin e-postası", {
                type: "email",
                placeholder: "selin@kayatekstil.com.tr",
              })}
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
