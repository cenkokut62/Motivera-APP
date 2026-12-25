import { newPasswordSchema } from "@motivera/shared";
import { Alert, Button, Field, Input } from "@motivera/ui";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { fieldErrors, supabase } from "../lib/supabase";
import { leakedPassword } from "../lib/breached";
import { AuthLayout, linkClass } from "../lib/ui";

// E-mail links land here with ?token_hash=… (supabase/templates); the token is spent only on a
// click, so mail scanners that open links cannot use it up. 2FA follows on /2fa.

const EXPIRED = "Bağlantı geçersiz veya süresi dolmuş.";

/** /sifre-yenile — new password from a reset e-mail. */
export function ResetPasswordPage() {
  return <SetPasswordPage type="recovery" />;
}

/** /davet — invited HQ staff set their first password. */
export function AcceptInvitePage() {
  return <SetPasswordPage type="invite" />;
}

function SetPasswordPage({ type }: { type: "recovery" | "invite" }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tokenHash = params.get("token_hash") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(tokenHash ? null : EXPIRED);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = newPasswordSchema.safeParse({ password, confirm });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    // A failed update keeps the verified session, so the token is spent only once.
    if (!verified) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) {
        setBusy(false);
        return setAlert(EXPIRED);
      }
      setVerified(true);
    }
    const leaked = await leakedPassword(parsed.data.password);
    if (leaked) {
      setBusy(false);
      return setErrors({ password: leaked });
    }
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    setBusy(false);
    if (error)
      return setErrors({
        password:
          error.code === "same_password"
            ? "Yeni şifre eskisiyle aynı olamaz"
            : error.code === "weak_password"
              ? "Bu şifre yeterince güçlü değil, başka bir şifre seçin"
              : "Şifre kaydedilemedi, tekrar deneyin",
      });
    navigate("/2fa", { replace: true });
  }

  return (
    <AuthLayout
      title={type === "invite" ? "HQ davetini kabul edin" : "Yeni şifre belirleyin"}
      description={
        type === "invite" && !alert
          ? "Şifrenizi belirleyin; ardından iki adımlı doğrulamayı kuracaksınız."
          : undefined
      }
    >
      {alert ? (
        <>
          <Alert>{alert}</Alert>
          {type === "invite" ? (
            <p className="text-sm text-foreground-muted">
              Sizi ekleyen kişiden daveti yeniden göndermesini isteyin.
            </p>
          ) : (
            <Link to="/sifremi-unuttum" className={`self-start text-sm ${linkClass}`}>
              Yeni bağlantı iste
            </Link>
          )}
        </>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <Field
            label={type === "invite" ? "Şifre" : "Yeni şifre"}
            hint="En az 10 karakter; büyük harf, küçük harf ve rakam içersin."
            error={errors.password}
          >
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                size="lg"
              />
            )}
          </Field>
          <Field label="Şifre (tekrar)" error={errors.confirm}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                size="lg"
              />
            )}
          </Field>
          <Button type="submit" disabled={busy} size="lg" className="w-full">
            {busy ? "Kaydediliyor…" : "Şifremi kaydet ve devam et"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
