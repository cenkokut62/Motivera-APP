import { loginSchema } from "@motivera/shared";
import { useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";
import { useTenantName } from "../lib/tenant";
import { Button, Input, Turnstile, type TurnstileHandle } from "@motivera/ui";
import { AuthLayout, Field, FormAlert, linkClass } from "../lib/ui";

type LoginResponse = {
  error?: string;
  until?: string;
  fields?: Record<string, string>;
  session?: { access_token: string; refresh_token: string };
};

const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short" });

export function LoginPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const tenantName = useTenantName(slug);
  const turnstile = useRef<TurnstileHandle>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = loginSchema.safeParse({ email, password, slug, turnstileToken: token });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    const { status, data } = await bffPost<LoginResponse>("/v1/auth/login", parsed.data);
    turnstile.current?.reset();

    if (status === 200 && data.session) {
      const { error } = await supabase.auth.setSession(data.session);
      setBusy(false);
      if (error) return setAlert("Oturum açılamadı. Sayfayı yenileyip tekrar deneyin.");
      return navigate(`/${slug}`, { replace: true });
    }
    setBusy(false);
    setPassword("");
    if (data.fields) return setErrors(data.fields);
    setAlert(
      data.error === "invalid_credentials"
        ? "E-posta veya şifre hatalı."
        : data.error === "locked" && data.until
          ? `Çok sayıda hatalı deneme yapıldı. Girişiniz ${timeFmt.format(new Date(data.until))} saatine kadar kilitli. Beklemek istemiyorsanız şifrenizi sıfırlayın.`
          : data.error === "email_not_confirmed"
            ? "E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzdaki doğrulama bağlantısına tıklayın."
            : data.error === "no_access"
              ? "Bu hesapla bu firmanın paneline giriş yetkiniz yok."
              : data.error === "rate_limited"
                ? "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin."
                : "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
    );
  }

  if (tenantName === null) return <UnknownTenant />;

  return (
    <AuthLayout tenantName={tenantName} title="Panele giriş">
      {notice && <FormAlert tone="success">{notice}</FormAlert>}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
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
        <Field label="Şifre" error={errors.password}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              size="lg"
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
          {errors.turnstileToken && <p className="text-sm text-danger">{errors.turnstileToken}</p>}
        </div>
        {alert && <FormAlert>{alert}</FormAlert>}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy ? "Giriş yapılıyor…" : "Giriş yap"}
        </Button>
      </form>
      <Link to={`/${slug}/sifremi-unuttum`} className={`self-start text-sm ${linkClass}`}>
        Şifremi unuttum
      </Link>
    </AuthLayout>
  );
}

export function UnknownTenant() {
  return (
    <AuthLayout title="Firma bulunamadı">
      <p className="text-base text-foreground-muted">
        Bu adreste bir firma paneli yok. Adresi firmanızdan aldığınız bağlantıyla karşılaştırın.
      </p>
    </AuthLayout>
  );
}
