import { recoverSchema } from "@motivera/shared";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { TURNSTILE_SITE_KEY, bffPost } from "../lib/supabase";
import { useTenantName } from "../lib/tenant";
import { Button, Input, Turnstile, type TurnstileHandle } from "@motivera/ui";
import { AuthLayout, Field, FormAlert, linkClass } from "../lib/ui";
import { UnknownTenant } from "./login";

export function ForgotPasswordPage() {
  const { slug = "" } = useParams();
  const tenantName = useTenantName(slug);
  const turnstile = useRef<TurnstileHandle>(null);
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = recoverSchema.safeParse({ email, slug, turnstileToken: token });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    const { status, data } = await bffPost<{ fields?: Record<string, string> }>(
      "/v1/auth/recover",
      parsed.data,
    );
    turnstile.current?.reset();
    setBusy(false);
    if (status === 200) return setSentTo(parsed.data.email);
    if (data.fields) return setErrors(data.fields);
    setAlert("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.");
  }

  if (tenantName === null) return <UnknownTenant />;

  return (
    <AuthLayout tenantName={tenantName} title="Şifremi unuttum">
      {sentTo ? (
        <FormAlert tone="success">
          <span className="font-medium">{sentTo}</span> adresine kayıtlı bir hesap varsa şifre
          sıfırlama bağlantısı gönderdik. Bağlantı 1 saat geçerlidir; e-posta birkaç dakikada
          gelmezse istenmeyen klasörüne bakın.
        </FormAlert>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <p className="text-base text-foreground-muted">
            Hesabınızın e-posta adresini yazın, şifrenizi yenilemeniz için bir bağlantı gönderelim.
          </p>
          <Field label="E-posta" error={errors.email}>
            {(p) => (
              <Input
                {...p}
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                size="lg"
              />
            )}
          </Field>
          <div className="flex flex-col gap-1.5">
            <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
            {errors.turnstileToken && (
              <p className="text-sm text-danger">{errors.turnstileToken}</p>
            )}
          </div>
          {alert && <FormAlert>{alert}</FormAlert>}
          <Button type="submit" disabled={busy} size="lg" className="w-full">
            {busy ? "Gönderiliyor…" : "Bağlantı gönder"}
          </Button>
        </form>
      )}
      <Link to={`/${slug}/giris`} className={`self-start text-sm ${linkClass}`}>
        Girişe dön
      </Link>
    </AuthLayout>
  );
}
