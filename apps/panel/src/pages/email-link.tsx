import { t } from "@motivera/ui/i18n";
import { newPasswordSchema } from "@motivera/shared";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { supabase } from "../lib/supabase";
import { leakedPassword } from "../lib/breached";
import { useTenantName } from "../lib/tenant";
import { Button, Input } from "@motivera/ui";
import { AuthLayout, Field, FormAlert, linkClass } from "../lib/ui";
import { TwoFactorForm, needsCode } from "./two-factor";

// E-mail links land here with ?token_hash=… (supabase/templates). The token is spent only on a click,
// so mail scanners that open links (Outlook Safe Links) cannot use it up.

const EXPIRED = t("Bağlantı geçersiz veya süresi dolmuş.");

/** /:slug/dogrula — sign-up e-mail confirmation. */
export function ConfirmEmailPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tenantName = useTenantName(slug);
  const tokenHash = params.get("token_hash") ?? "";
  const [alert, setAlert] = useState<string | null>(tokenHash ? null : EXPIRED);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    setBusy(false);
    if (error) return setAlert(`${EXPIRED} ${t("Doğrulanmış hesabınızla giriş yapmayı deneyin.")}`);
    navigate(slug ? `/${slug}` : "/", { replace: true });
  }

  return (
    <AuthLayout tenantName={tenantName} title={t("E-posta adresinizi doğrulayın")}>
      <p className="text-base text-foreground-muted">
        {t("Doğruladıktan sonra firmanızın paneline yönlendirileceksiniz.")}
      </p>
      {alert && <FormAlert>{alert}</FormAlert>}
      {tokenHash && !alert && (
        <Button type="button" onClick={confirm} disabled={busy} size="lg" className="w-full">
          {busy ? t("Doğrulanıyor…") : t("E-postamı doğrula")}
        </Button>
      )}
      <Link to="/" className={`self-start text-sm ${linkClass}`}>
        {t("Girişe git")}
      </Link>
    </AuthLayout>
  );
}

/** /:slug/sifre-yenile — new password from a reset e-mail. */
export function ResetPasswordPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tenantName = useTenantName(slug);
  const tokenHash = params.get("token_hash") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(tokenHash ? null : EXPIRED);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const [askCode, setAskCode] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = newPasswordSchema.safeParse({ password, confirm });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    // A failed update (e.g. password reused) keeps the verified session, so the token is spent only once.
    if (!verified) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error) {
        setBusy(false);
        return setAlert(EXPIRED);
      }
      setVerified(true);
    }
    // With an authenticator app the mailbox alone does not change the password.
    if (await needsCode()) {
      setBusy(false);
      return setAskCode(true);
    }
    await save(parsed.data.password);
  }

  async function save(next: string) {
    setAskCode(false);
    setBusy(true);
    const leaked = await leakedPassword(next);
    if (leaked) {
      setBusy(false);
      return setErrors({ password: leaked });
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    setBusy(false);
    if (error)
      return setErrors({
        password:
          error.code === "same_password"
            ? t("Yeni şifre eskisiyle aynı olamaz")
            : error.code === "weak_password"
              ? t("Bu şifre yeterince güçlü değil, başka bir şifre seçin")
              : t("Şifre kaydedilemedi, tekrar deneyin"),
      });
    navigate(slug ? `/${slug}` : "/", { replace: true });
  }

  return (
    <AuthLayout tenantName={tenantName} title={t("Yeni şifre belirleyin")}>
      {alert ? (
        <>
          <FormAlert>{alert}</FormAlert>
          <Link to="/sifremi-unuttum" className={`self-start text-sm ${linkClass}`}>
            {t("Yeni bağlantı iste")}
          </Link>
        </>
      ) : askCode ? (
        <TwoFactorForm onDone={() => void save(password)} />
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <Field label={t("Yeni şifre")} error={errors.password}>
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
          <p className="-mt-3 text-sm text-foreground-muted">
            {t("En az 10 karakter; büyük harf, küçük harf ve rakam içersin.")}
          </p>
          <Field label={t("Yeni şifre (tekrar)")} error={errors.confirm}>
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
            {busy ? t("Kaydediliyor…") : t("Şifremi kaydet")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
