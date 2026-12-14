import { hqLoginSchema, hqRecoverSchema } from "@motivera/shared";
import { Alert, Button, Field, Input, Turnstile, type TurnstileHandle } from "@motivera/ui";
import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { TURNSTILE_SITE_KEY, bffPost, fieldErrors, supabase } from "../lib/supabase";
import { AuthLayout, linkClass } from "../lib/ui";

type LoginResponse = {
  error?: string;
  until?: string;
  fields?: Record<string, string>;
  session?: { access_token: string; refresh_token: string };
};

const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short" });

/** /giris — e-mail + password through the BFF lock; the TOTP step follows on /2fa. */
export function LoginPage() {
  const navigate = useNavigate();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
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
    const parsed = hqLoginSchema.safeParse({ email, password, turnstileToken: token });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    const { status, data } = await bffPost<LoginResponse>("/v1/auth/hq/login", parsed.data);
    turnstile.current?.reset();

    if (status === 200 && data.session) {
      const { error } = await supabase.auth.setSession(data.session);
      setBusy(false);
      if (error) return setAlert("Oturum açılamadı. Sayfayı yenileyip tekrar deneyin.");
      return navigate("/2fa", { replace: true });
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
            ? "E-posta adresiniz henüz doğrulanmadı."
            : data.error === "rate_limited"
              ? "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin."
              : "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
    );
  }

  return (
    <AuthLayout title="HQ girişi" description="Motivera ekibine özel yönetim paneli.">
      {notice && <Alert tone="success">{notice}</Alert>}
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
        {alert && <Alert>{alert}</Alert>}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy ? "Giriş yapılıyor…" : "Devam et"}
        </Button>
      </form>
      <Link to="/sifremi-unuttum" className={`self-start text-sm ${linkClass}`}>
        Şifremi unuttum
      </Link>
    </AuthLayout>
  );
}

/** /sifremi-unuttum — always "sent", so the page never tells who has an account. */
export function ForgotPasswordPage() {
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
    const parsed = hqRecoverSchema.safeParse({ email, turnstileToken: token });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    const { status, data } = await bffPost<{ fields?: Record<string, string> }>(
      "/v1/auth/hq/recover",
      parsed.data,
    );
    turnstile.current?.reset();
    setBusy(false);
    if (status === 200) return setSentTo(parsed.data.email);
    if (data.fields) return setErrors(data.fields);
    setAlert("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.");
  }

  return (
    <AuthLayout
      title="Şifrenizi sıfırlayın"
      description={sentTo ? undefined : "Hesabınızın e-posta adresini yazın, bağlantı gönderelim."}
    >
      {sentTo ? (
        <Alert tone="success" title="E-postanızı kontrol edin">
          {sentTo} bir HQ hesabına aitse sıfırlama bağlantısı gönderildi. Bağlantı 1 saat
          geçerlidir.
        </Alert>
      ) : (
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
          <div className="flex flex-col gap-1.5">
            <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
            {errors.turnstileToken && (
              <p className="text-sm text-danger">{errors.turnstileToken}</p>
            )}
          </div>
          {alert && <Alert>{alert}</Alert>}
          <Button type="submit" disabled={busy} size="lg" className="w-full">
            {busy ? "Gönderiliyor…" : "Sıfırlama bağlantısı gönder"}
          </Button>
        </form>
      )}
      <Link to="/giris" className={`self-start text-sm ${linkClass}`}>
        Girişe dön
      </Link>
    </AuthLayout>
  );
}
