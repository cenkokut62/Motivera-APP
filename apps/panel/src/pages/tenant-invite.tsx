import { t, dateLocale } from "@motivera/ui/i18n";
import {
  EMPLOYEE_RANGES,
  SECTORS,
  SIGNUP_TITLES,
  acceptInviteAccountSchema,
  acceptInviteSchema,
} from "@motivera/shared";
import {
  Alert,
  AuthShell,
  Button,
  Field,
  Input,
  PhoneInput,
  Turnstile,
  type TurnstileHandle,
} from "@motivera/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Logo } from "../lib/logo";
import { PanelLanguage } from "../lib/language";
import { SITE_URL, TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { Choice, Consents, Fieldset, useFocusFirstError } from "./signup-form";

interface Invite {
  companyName: string;
  slug: string;
  ownerName: string;
  ownerEmail: string;
  hasAccount: boolean;
  hasPhone: boolean;
}

const OFFLINE = t("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.");
const timeFmt = new Intl.DateTimeFormat(dateLocale(), { timeStyle: "short" });

/** /davet#<token> — the owner of a firm HQ invited (doc §18). The link is spent only by the form. */
export function TenantInvitePage() {
  const token = useLocation().hash.slice(1);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [problem, setProblem] = useState<"gone" | "offline" | "failed" | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    const { status, data } = await bffPost<Invite>("/v1/auth/tenant-invite", { token });
    // Cleared on failure too: an invite cancelled while its form was open must not stay on screen.
    setInvite(status === 200 ? data : null);
    if (status !== 200) setProblem(status === 404 ? "gone" : status === 0 ? "offline" : "failed");
  }, [token]);
  useEffect(() => void load(), [load]);

  return (
    <AuthShell
      wide={Boolean(invite)}
      logo={
        <a href={SITE_URL} aria-label={t("Motivera ana sayfa")} className="inline-block">
          <Logo className="h-7 w-auto" />
        </a>
      }
      eyebrow={invite && t("14 gün ücretsiz · Kredi kartı gerekmez")}
      title={
        invite
          ? t("{firm} panelini açın", { firm: invite.companyName })
          : problem === "gone"
            ? t("Bu davet artık geçerli değil")
            : t("Firma davetiniz")
      }
      description={
        invite
          ? invite.hasAccount
            ? t("{email} adresiyle bir Motivera hesabınız var. Firmayı bu hesapla açarsınız.", {
                email: invite.ownerEmail,
              })
            : t("Merhaba {name}, birkaç bilgiyle firmanızın hesabı hazır olur.", {
                name: invite.ownerName,
              })
          : problem === "gone"
            ? t(
                "Davet kabul edilmiş, iptal edilmiş ya da süresi dolmuş olabilir. Yeni bir davet için sizi davet eden kişiye ya da destek@motivera.app adresine yazın.",
              )
            : undefined
      }
      footer={`© ${new Date().getFullYear()} Motivera`}
    >
      <PanelLanguage className="self-end" />
      {invite ? (
        <InviteForm key={String(invite.hasAccount)} token={token} invite={invite} reload={load} />
      ) : problem === "gone" ? (
        <p className="text-sm">
          {t("Daveti kabul ettiyseniz")}{" "}
          <Link to="/" className={linkClass}>
            {t("giriş yapın")}
          </Link>
          .
        </p>
      ) : problem ? (
        <>
          <Alert>
            {problem === "offline"
              ? OFFLINE
              : t("Davetiniz şu an yüklenemedi. Birkaç dakika sonra tekrar deneyin.")}
          </Alert>
          <Button className="self-start" variant="secondary" onClick={() => void load()}>
            {t("Yeniden dene")}
          </Button>
        </>
      ) : (
        <p role="status" className="text-sm text-foreground-muted">
          {t("Davetiniz yükleniyor…")}
        </p>
      )}
    </AuthShell>
  );
}

function InviteForm({
  token,
  invite,
  reload,
}: {
  token: string;
  invite: Invite;
  reload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const turnstile = useRef<TurnstileHandle>(null);
  const [form, setForm] = useState({
    fullName: invite.ownerName,
    phone: "",
    password: "",
    employeeRange: "",
    sector: "",
    title: "",
    acceptTerms: false,
    marketingConsent: false,
    turnstileToken: "",
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const focusFirstError = useFocusFirstError();

  const set = (key: keyof typeof form, value: string | boolean) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };
  const fail = (next: Record<string, string>) => {
    setErrors(next);
    focusFirstError();
  };

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const schema = !invite.hasAccount
      ? acceptInviteSchema
      : invite.hasPhone
        ? acceptInviteAccountSchema.omit({ phone: true })
        : acceptInviteAccountSchema;
    const parsed = schema.safeParse({ ...form, token });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return fail(next);
    }
    setBusy(true);
    const { status, data } = await bffPost<{
      slug?: string;
      session?: { access_token: string; refresh_token: string } | null;
      error?: string;
      until?: string;
      fields?: Record<string, string>;
    }>("/v1/auth/tenant-invite/accept", parsed.data);

    if (status === 201) {
      const { error } = data.session
        ? await supabase.auth.setSession(data.session)
        : { error: true };
      return navigate(error ? "/" : `/${data.slug}`, {
        replace: true,
        state: error
          ? { notice: t("Firmanız açıldı. E-postanız ve şifrenizle giriş yapın.") }
          : null,
      });
    }
    turnstile.current?.reset();
    setBusy(false);
    // Cancelled, or an account was opened meanwhile: the page shows how things are now.
    if (data.error === "not_found" || data.error === "account_exists") return reload();
    if (data.fields) return fail(data.fields);
    if (data.error === "invalid_credentials") return fail({ password: t("Şifre hatalı") });
    fail({
      form:
        data.error === "in_use"
          ? invite.hasPhone
            ? t(
                "Bu hesapla ya da e-posta alan adıyla daha önce bir firma açılmış. İkinci bir firma için destek@motivera.app adresine yazın.",
              )
            : t(
                "Bu telefon numarası ya da e-posta alan adı başka bir firma hesabında kayıtlı. Başka bir numara yazın ya da destek@motivera.app adresine yazın.",
              )
          : data.error === "locked" && data.until
            ? t(
                "Çok sayıda hatalı deneme yapıldı. {time} saatinden sonra tekrar deneyin ya da şifrenizi sıfırlayın.",
                { time: timeFmt.format(new Date(data.until)) },
              )
            : data.error === "email_not_confirmed"
              ? t(
                  "Hesabınızın e-posta adresi henüz doğrulanmadı. Gelen kutunuzdaki doğrulama bağlantısına tıklayıp bu sayfaya dönün.",
                )
              : data.error === "rate_limited"
                ? t("Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin.")
                : status === 0
                  ? OFFLINE
                  : t("Firmanız açılamadı. Lütfen tekrar deneyin."),
    });
  }

  const phone = !invite.hasPhone && (
    <Field
      label={t("Cep telefonu")}
      hint={t("Yalnızca Türkiye (+90). Mobil uygulamaya bu numarayla girersiniz.")}
      error={errors.phone}
    >
      {(p) => (
        <PhoneInput
          {...p}
          size="lg"
          countries={["TR"]}
          value={form.phone}
          onChange={(v) => set("phone", v)}
        />
      )}
    </Field>
  );
  const title = (
    <Field label={t("Unvanınız")} error={errors.title}>
      {(p) => (
        <Choice
          {...p}
          value={form.title}
          onChange={(v) => set("title", v)}
          options={SIGNUP_TITLES}
          placeholder={t("Seçin")}
        />
      )}
    </Field>
  );
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-9">
      <Fieldset legend={t("Sizin bilgileriniz")}>
        {!invite.hasAccount && (
          <Field label={t("Ad soyad")} error={errors.fullName}>
            {(p) => (
              <Input
                {...p}
                size="lg"
                autoComplete="name"
                value={form.fullName}
                onChange={(e) => set("fullName", e.target.value)}
              />
            )}
          </Field>
        )}
        {title}
        <Field
          label={t("E-posta")}
          hint={t("Davet bu adrese gönderildi; panele bununla girersiniz.")}
        >
          {(p) => (
            <Input
              {...p}
              size="lg"
              type="email"
              autoComplete="username"
              readOnly
              value={invite.ownerEmail}
            />
          )}
        </Field>
        {phone}
        <Field
          label={invite.hasAccount ? t("Motivera şifreniz") : t("Şifre")}
          hint={
            invite.hasAccount
              ? t("Bu adresle kullandığınız mevcut şifre.")
              : t("En az 10 karakter; büyük harf, küçük harf ve rakam içersin.")
          }
          error={errors.password}
          className="sm:col-span-2"
        >
          {(p) => (
            <Input
              {...p}
              size="lg"
              type="password"
              autoComplete={invite.hasAccount ? "current-password" : "new-password"}
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
            />
          )}
        </Field>
        {invite.hasAccount && (
          <Link
            to="/sifremi-unuttum"
            target="_blank"
            className={`text-sm sm:col-span-2 ${linkClass}`}
          >
            {t("Şifremi unuttum")}
          </Link>
        )}
      </Fieldset>

      <Fieldset legend={t("Firmanız")}>
        <div className="flex flex-col gap-0.5 rounded-card bg-surface px-4 py-3 ring-1 ring-border/70 sm:col-span-2">
          <span className="font-medium [overflow-wrap:anywhere]">{invite.companyName}</span>
          <span className="font-mono text-sm text-foreground-muted [overflow-wrap:anywhere]">
            panel.motivera.app/{invite.slug}
          </span>
          <span className="text-[0.8125rem] text-foreground-muted">
            {t("İkisini de panelinizden daha sonra değiştirebilirsiniz.")}
          </span>
        </div>
        <Field label={t("Çalışan sayısı")} error={errors.employeeRange}>
          {(p) => (
            <Choice
              {...p}
              value={form.employeeRange}
              onChange={(v) => set("employeeRange", v)}
              options={EMPLOYEE_RANGES}
              placeholder={t("Seçin")}
            />
          )}
        </Field>
        <Field label={t("Sektör")} error={errors.sector}>
          {(p) => (
            <Choice
              {...p}
              value={form.sector}
              onChange={(v) => set("sector", v)}
              options={SECTORS}
              placeholder={t("Seçin")}
            />
          )}
        </Field>
      </Fieldset>

      <Fieldset legend={t("Onaylar")}>
        <Consents
          terms={form.acceptTerms}
          onTerms={(v) => set("acceptTerms", v)}
          termsError={errors.acceptTerms}
          marketing={form.marketingConsent}
          onMarketing={(v) => set("marketingConsent", v)}
        />
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Turnstile
            ref={turnstile}
            siteKey={TURNSTILE_SITE_KEY}
            // Not set(): the reset after a failed try would clear the server's message.
            onToken={(t) => {
              setForm((f) => ({ ...f, turnstileToken: t }));
              if (t) setErrors((e) => ({ ...e, turnstileToken: undefined }));
            }}
          />
          {errors.turnstileToken && (
            <p role="alert" className="text-sm text-danger">
              {t(errors.turnstileToken)}
            </p>
          )}
        </div>
      </Fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {errors.form && <Alert>{errors.form}</Alert>}
        <Button type="submit" size="lg" disabled={busy} className="w-full sm:w-auto sm:self-start">
          {busy ? t("Firmanız açılıyor…") : t("Daveti kabul et ve başla")}
        </Button>
      </div>
    </form>
  );
}
