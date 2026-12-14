import { newPasswordSchema } from "@motivera/shared";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { bffPost, supabase } from "../lib/supabase";
import { useTenantName } from "../lib/tenant";
import { Button, Input } from "@motivera/ui";
import { AuthLayout, Field, FormAlert, linkClass } from "../lib/ui";

// E-mail links land here with ?token_hash=… (supabase/templates). The token is spent only on a click,
// so mail scanners that open links (Outlook Safe Links) cannot use it up.

const EXPIRED = "Bağlantı geçersiz veya süresi dolmuş.";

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
    if (error) return setAlert(`${EXPIRED} Doğrulanmış hesabınızla giriş yapmayı deneyin.`);
    navigate(slug ? `/${slug}` : "/", { replace: true });
  }

  return (
    <AuthLayout tenantName={tenantName} title="E-posta adresinizi doğrulayın">
      <p className="text-base text-foreground-muted">
        Doğruladıktan sonra firmanızın paneline yönlendirileceksiniz.
      </p>
      {alert && <FormAlert>{alert}</FormAlert>}
      {tokenHash && !alert && (
        <Button type="button" onClick={confirm} disabled={busy} size="lg" className="w-full">
          {busy ? "Doğrulanıyor…" : "E-postamı doğrula"}
        </Button>
      )}
      {slug && (
        <Link to={`/${slug}/giris`} className={`self-start text-sm ${linkClass}`}>
          Girişe git
        </Link>
      )}
    </AuthLayout>
  );
}

/** /:slug/sifre-yenile — new password from a reset e-mail. */
export function ResetPasswordPage() {
  return <SetPasswordPage type="recovery" />;
}

/** /:slug/davet — an invited member accepts and sets their first password. */
export function AcceptInvitePage() {
  return <SetPasswordPage type="invite" />;
}

function SetPasswordPage({ type }: { type: "recovery" | "invite" }) {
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
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) {
        setBusy(false);
        return setAlert(EXPIRED);
      }
      setVerified(true);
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
    navigate(slug ? `/${slug}` : "/", { replace: true });
  }

  return (
    <AuthLayout
      tenantName={tenantName}
      title={type === "invite" ? "Daveti kabul edin" : "Yeni şifre belirleyin"}
    >
      {type === "invite" && !alert && (
        <p className="-mt-2 text-base text-foreground-muted">
          Panele girmek için kendinize bir şifre belirleyin.
        </p>
      )}
      {alert ? (
        <>
          <FormAlert>{alert}</FormAlert>
          {type === "invite" ? (
            <p className="text-sm text-foreground-muted">
              Sizi davet eden yetkiliden daveti yeniden göndermesini isteyin.
            </p>
          ) : (
            slug && (
              <Link to={`/${slug}/sifremi-unuttum`} className={`self-start text-sm ${linkClass}`}>
                Yeni bağlantı iste
              </Link>
            )
          )}
        </>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <Field label={type === "invite" ? "Şifre" : "Yeni şifre"} error={errors.password}>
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
            En az 10 karakter; büyük harf, küçük harf ve rakam içersin.
          </p>
          <Field
            label={type === "invite" ? "Şifre (tekrar)" : "Yeni şifre (tekrar)"}
            error={errors.confirm}
          >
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
            {busy
              ? "Kaydediliyor…"
              : type === "invite"
                ? "Şifremi belirle ve gir"
                : "Şifremi kaydet"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

const JOIN_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  404: `${EXPIRED} Firmadan yeniden davet isteyin.`,
  409: "Davet kabul edilemedi: personel kartı değişmiş. Firmadan yeniden davet isteyin.",
  429: "Kısa sürede çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.",
};

/**
 * /:slug/katil#token — an account that already uses Motivera accepts a tenant's invitation.
 * The token sits in the fragment (never sent to a server) and is spent only on the click.
 */
export function JoinTenantPage() {
  const { slug } = useParams();
  const tenantName = useTenantName(slug);
  const [token] = useState(() => window.location.hash.slice(1));
  const [alert, setAlert] = useState<string | null>(token ? null : EXPIRED);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function accept() {
    setBusy(true);
    const { status } = await bffPost(
      `/v1/tenants/${encodeURIComponent(slug ?? "")}/invitations/accept`,
      { token },
    );
    setBusy(false);
    if (status === 200) return setDone(true);
    setAlert(JOIN_ERRORS[status] ?? "Davet kabul edilemedi, tekrar deneyin.");
  }

  return (
    <AuthLayout
      tenantName={tenantName}
      title={done ? "Davet kabul edildi" : "Firma davetini kabul edin"}
    >
      <p className="text-base text-foreground-muted">
        {done
          ? "Mevcut Motivera şifrenizle bu firmanın paneline giriş yapabilirsiniz."
          : `${tenantName ?? "Firma"} sizi Motivera paneline davet etti. Kabul ettiğinizde hesabınız firmadaki personel kartınıza bağlanır.`}
      </p>
      {alert && <FormAlert>{alert}</FormAlert>}
      {done ? (
        <Button asChild size="lg" className="w-full">
          <Link to={`/${slug}/giris`}>Panele giriş yap</Link>
        </Button>
      ) : (
        token &&
        !alert && (
          <Button type="button" onClick={accept} disabled={busy} size="lg" className="w-full">
            {busy ? "Kabul ediliyor…" : "Daveti kabul et"}
          </Button>
        )
      )}
    </AuthLayout>
  );
}
