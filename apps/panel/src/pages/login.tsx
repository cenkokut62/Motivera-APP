import { t, dateLocale } from "@motivera/ui/i18n";
import { loginSchema, newPasswordSchema } from "@motivera/shared";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";
import { PanelLanguage } from "../lib/language";
import { supportMode } from "../lib/support-mode";
import { type PanelTenant, movedPath, myPanels } from "../lib/tenant";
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

const timeFmt = new Intl.DateTimeFormat(dateLocale(), { timeStyle: "short" });

const OFFLINE = t("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.");
const NO_PANEL = t(
  "Bu hesabın web paneline giriş yetkisi yok. Personel işlemleri için Motivera mobil uygulamasını kullanın.",
);

/** / — the common sign-in page. The tenant is found after sign-in, so nobody has to know an address. */
export function LoginPage() {
  const navigate = useNavigate();
  const state = useLocation().state as { notice?: string; from?: string } | null;
  const routeNotice = state?.notice;
  // Several tenants: the person picks one.
  const [panels, setPanels] = useState<PanelTenant[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [ticket, setTicket] = useState<string | null>(null);
  const [passwordSet, setPasswordSet] = useState(false);
  const notice = passwordSet ? t("Şifreniz belirlendi. Yeni şifrenizle giriş yapın.") : routeNotice;
  const turnstile = useRef<TurnstileHandle>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Signed in: open the page asked for, the only panel, or the choice. */
  async function openPanel() {
    const list = await myPanels();
    if (!list) return setAlert(OFFLINE);
    if (!list.length) {
      await supabase.auth.signOut({ scope: "local" });
      return setAlert(NO_PANEL);
    }
    const from = state?.from;
    if (from) {
      const open = (path: string) => list.some((t) => t.slug === path.split(/[/?#]/)[1]);
      const target = open(from) ? from : await movedPath(from);
      if (target && open(target)) return navigate(target, { replace: true });
    }
    if (list.length === 1) return navigate(`/${list[0]!.slug}`, { replace: true });
    setPanels(list);
  }

  useEffect(() => {
    // An unknown address inside a support session leads here: go back into the panel.
    if (supportMode) return window.location.replace(`/${supportMode.slug}`);
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await openPanel();
      setChecking(false);
    })();
    // Once: an open session skips the form.
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = loginSchema.safeParse({ email, password, turnstileToken: token });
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
      if (error) setAlert(t("Oturum açılamadı. Sayfayı yenileyip tekrar deneyin."));
      else await openPanel();
      return setBusy(false);
    }
    setBusy(false);
    setPassword("");
    if (data.fields) return setErrors(data.fields);
    setAlert(
      data.error === "invalid_credentials"
        ? t("E-posta veya şifre hatalı.")
        : data.error === "locked" && data.until
          ? t(
              "Çok sayıda hatalı deneme yapıldı. Girişiniz {time} saatine kadar kilitli. Beklemek istemiyorsanız şifrenizi sıfırlayın.",
              { time: timeFmt.format(new Date(data.until)) },
            )
          : data.error === "email_not_confirmed"
            ? t(
                "E-posta adresiniz henüz doğrulanmadı. Gelen kutunuzdaki doğrulama bağlantısına tıklayın.",
              )
            : data.error === "no_access"
              ? NO_PANEL
              : data.error === "rate_limited"
                ? t("Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin.")
                : OFFLINE,
    );
  }

  if (checking)
    return (
      <p role="status" className="sr-only">
        {t("Yükleniyor")}
      </p>
    );
  if (panels)
    return (
      <AuthLayout
        title={t("Firma seçin")}
        description={t("Hesabınız birden fazla firmanın panelini açıyor.")}
      >
        <ul className="flex flex-col gap-2">
          {panels.map((t) => (
            <li key={t.slug}>
              <Link
                to={`/${t.slug}`}
                className="flex flex-col rounded-card bg-surface px-4 py-3 ring-1 ring-border/70 hover:ring-primary/50 focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:outline-none"
              >
                <span className="font-medium">{t.name}</span>
                <span className="font-mono text-xs text-foreground-muted">
                  panel.motivera.app/{t.slug}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className={`self-start text-sm ${linkClass}`}
          onClick={async () => {
            await supabase.auth.signOut({ scope: "local" });
            setPanels(null);
          }}
        >
          {t("Çıkış yap")}
        </button>
      </AuthLayout>
    );
  if (ticket)
    return (
      <SetPasswordForm
        ticket={ticket}
        onDone={(ok) => {
          setTicket(null);
          setPasswordSet(ok);
          if (!ok) setAlert(t("Süre doldu. Geçici kodunuzla yeniden giriş yapın."));
        }}
      />
    );

  return (
    <AuthLayout title={t("Panele giriş")}>
      <PanelLanguage className="self-end" />
      {notice && <FormAlert tone="success">{notice}</FormAlert>}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label={t("E-posta")} error={errors.email}>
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
          label={t("Şifre")}
          hint={t("İlk girişte size gönderilen 6 haneli geçici kodu yazın.")}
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
          {errors.turnstileToken && (
            <p className="text-sm text-danger">{t(errors.turnstileToken)}</p>
          )}
        </div>
        {alert && <FormAlert>{alert}</FormAlert>}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy ? t("Giriş yapılıyor…") : t("Giriş yap")}
        </Button>
      </form>
      <Link to="/sifremi-unuttum" className={`self-start text-sm ${linkClass}`}>
        {t("Şifremi unuttum")}
      </Link>
      <p className="border-t border-border pt-5 text-sm text-foreground-muted">
        {t("Firmanız henüz Motivera kullanmıyor mu?")}{" "}
        <Link to="/kayit" className={linkClass}>
          {t("14 gün ücretsiz deneyin")}
        </Link>
      </p>
    </AuthLayout>
  );
}

/** First sign-in: the temporary code was right; the session comes after a normal login. */
function SetPasswordForm({ ticket, onDone }: { ticket: string; onDone: (ok: boolean) => void }) {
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
        ? t("Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin.")
        : t("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin."),
    );
  }

  return (
    <AuthLayout title={t("Yeni şifre belirleyin")}>
      <p className="text-base text-foreground-muted">
        {t(
          "Geçici kodunuz doğrulandı. Devam etmek için kendi şifrenizi belirleyin: en az 10 karakter, büyük harf, küçük harf ve rakam.",
        )}
      </p>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label={t("Yeni şifre")} error={errors.password}>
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
        {alert && <FormAlert>{alert}</FormAlert>}
        <Button type="submit" disabled={busy} size="lg" className="w-full">
          {busy ? t("Kaydediliyor…") : t("Şifreyi kaydet")}
        </Button>
      </form>
    </AuthLayout>
  );
}
