import { loginSchema, newPasswordSchema } from "@motivera/shared";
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
  /** A correct temporary code: the person sets a password before any session (doc §6). */
  status?: "set_password";
  ticket?: string;
};

const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short" });

export function LoginPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const routeNotice = (useLocation().state as { notice?: string } | null)?.notice;
  const [ticket, setTicket] = useState<string | null>(null);
  const [passwordSet, setPasswordSet] = useState(false);
  const notice = passwordSet ? "Şifreniz belirlendi. Yeni şifrenizle giriş yapın." : routeNotice;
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

    if (status === 200 && data.ticket) {
      setBusy(false);
      setPassword("");
      return setTicket(data.ticket);
    }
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
  if (ticket)
    return (
      <SetPasswordForm
        tenantName={tenantName}
        ticket={ticket}
        onDone={(ok) => {
          setTicket(null);
          setPasswordSet(ok);
          if (!ok) setAlert("Süre doldu. Geçici kodunuzla yeniden giriş yapın.");
        }}
      />
    );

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
        <Field
          label="Şifre"
          hint="İlk girişte size gönderilen 6 haneli geçici kodu yazın."
          error={errors.password}
        >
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

/** First sign-in: the temporary code was right; the session comes after a normal login. */
function SetPasswordForm({
  tenantName,
  ticket,
  onDone,
}: {
  tenantName: string | undefined;
  ticket: string;
  onDone: (ok: boolean) => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = newPasswordSchema.safeParse({ password, confirm });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setAlert(null);
    setBusy(true);
    const { status, data } = await bffPost<{
      ok?: boolean;
      error?: string;
      fields?: Record<string, string>;
    }>("/v1/auth/set-password", { ticket, password });
    setBusy(false);
    if (data.ok) return onDone(true);
    if (data.error === "invalid_ticket") return onDone(false);
    if (data.fields) return setErrors(data.fields);
    setAlert(
      status === 429
        ? "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin."
        : "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
    );
  }

  return (
    <AuthLayout tenantName={tenantName} title="Yeni şifre belirleyin">
      <p className="text-base text-foreground-muted">
        Geçici kodunuz doğrulandı. Devam etmek için kendi şifrenizi belirleyin: en az 10 karakter,
        büyük harf, küçük harf ve rakam.
      </p>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label="Yeni şifre" error={errors.password}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="new-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              size="lg"
            />
          )}
        </Field>
        <Field label="Yeni şifre (tekrar)" error={errors.confirm}>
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
        {alert && <FormAlert>{alert}</FormAlert>}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy ? "Kaydediliyor…" : "Şifreyi kaydet"}
        </Button>
      </form>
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
