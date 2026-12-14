import { cardInviteSchema } from "@motivera/shared";
import { Alert, Button, Dialog, DialogContent, Field, Input, toast } from "@motivera/ui";
import { Mail, MailPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { bffPost, supabase } from "../lib/supabase";
import { type Role, RoleChoices, loadRoles, toggle } from "./members";

type Answer = {
  status?: "invited" | "invitation_sent" | "resent";
  error?: string;
  fields?: Record<string, string>;
};

const ERRORS: Record<string, string> = {
  "0": "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  "401": "Oturumunuz sona erdi. Yeniden giriş yapın.",
  "403": "Seçtiğiniz rolleri atama yetkiniz yok ya da bu kart davet edilemez.",
  "429": "Kısa sürede çok fazla davet gönderildi. Biraz sonra tekrar deneyin.",
  "502": "Davet e-postası gönderilemedi. Tekrar deneyin.",
  already_member: "Bu kişi zaten panelde yetkili.",
  card_left: "Ayrılan personele panel erişimi verilemez.",
  card_taken: "Bu kart başka bir hesaba bağlı. Kartta kayıtlı hesabın e-postasını yazın.",
  user_has_card: "Bu e-posta firmadaki başka bir personel kartına bağlı.",
};

/** "Panel erişimi ver" on the personnel card: e-mail + roles, sent to the BFF (doc §6). */
export function PanelAccessDialog({
  open,
  onOpenChange,
  employeeId,
  name,
  defaultEmail,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeId: string;
  name: string;
  defaultEmail: string;
}) {
  const panel = usePanel();
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [email, setEmail] = useState(defaultEmail);
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail(defaultEmail);
    setRoleIds(new Set());
    setErrors({});
    setAlert(null);
    let cancelled = false;
    loadRoles(panel.tenantId, panel.permissions).then(
      (r) => !cancelled && setRoles(r.filter((x) => x.grantable)),
      () => !cancelled && setAlert("Roller yüklenemedi. Sayfayı yenileyin."),
    );
    return () => {
      cancelled = true;
    };
  }, [open, defaultEmail, panel.tenantId, panel.permissions]);

  async function submit() {
    const parsed = cardInviteSchema.safeParse({ email, roleIds: [...roleIds] });
    const next: Record<string, string> = {};
    for (const issue of parsed.error?.issues ?? []) next[String(issue.path[0])] ??= issue.message;
    if (parsed.success && !roles?.some((r) => roleIds.has(r.id) && r.panelAccess))
      next.roleIds = "Seçtiğiniz rollerden biri panel erişimi vermeli.";
    setErrors(next);
    if (!parsed.success || next.roleIds) return;
    setAlert(null);
    setBusy(true);
    const { data: session } = await supabase.auth.getSession();
    const { status, data } = await bffPost<Answer>(
      `/v1/tenants/${encodeURIComponent(panel.slug)}/employees/${employeeId}/access`,
      parsed.data,
      session.session?.access_token,
    );
    setBusy(false);
    if (status === 400 && data.fields) return setErrors(data.fields);
    if (!data.status)
      return setAlert(
        ERRORS[data.error ?? ""] ??
          ERRORS[String(status)] ??
          "Davet gönderilemedi, tekrar deneyin.",
      );
    onOpenChange(false);
    panel.refresh();
    toast.success(data.status === "resent" ? "Davet yeniden gönderildi" : "Davet gönderildi", {
      description:
        data.status === "invitation_sent"
          ? `${parsed.data.email} zaten Motivera kullanıyor; kabul edince firmaya bağlanır. Bağlantı 7 gün geçerli.`
          : `${parsed.data.email} · Şifre belirleme bağlantısı 1 saat geçerli.`,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Panel erişimi ver"
        description={`${name} web paneline bu e-postayla girer. Mobil uygulama girişi personel kartıyla zaten açıktır.`}
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Vazgeç
            </Button>
            <Button form="access-form" type="submit" disabled={busy || !roles?.length}>
              <MailPlus />
              {busy ? "Gönderiliyor…" : "Davet gönder"}
            </Button>
          </>
        }
      >
        <form
          id="access-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Giriş e-postası"
            hint="Hesabı olmayan adrese şifre belirleme, Motivera kullanan adrese kabul bağlantısı gider."
            error={errors.email}
          >
            {(p) => (
              <div className="relative">
                <Mail
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
                />
                <Input
                  {...p}
                  type="email"
                  autoComplete="off"
                  className="pl-9"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            )}
          </Field>
          {roles ? (
            <RoleChoices
              roles={roles}
              selected={roleIds}
              onToggle={(id) => setRoleIds((s) => toggle(s, id))}
            />
          ) : (
            <p className="text-sm text-foreground-muted">Roller yükleniyor…</p>
          )}
          {errors.roleIds && (
            <p role="alert" className="text-sm text-danger">
              {errors.roleIds}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
