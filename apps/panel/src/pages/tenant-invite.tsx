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

const OFFLINE = "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.";
const timeFmt = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short" });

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
        <a href={SITE_URL} aria-label="Motivera ana sayfa" className="inline-block">
          <Logo className="h-7 w-auto" />
        </a>
      }
      eyebrow={invite && "14 gün ücretsiz · Kredi kartı gerekmez"}
      title={
        invite
          ? `${invite.companyName} panelini açın`
          : problem === "gone"
            ? "Bu davet artık geçerli değil"
            : "Firma davetiniz"
      }
      description={
        invite
          ? invite.hasAccount
            ? `${invite.ownerEmail} adresiyle bir Motivera hesabınız var. Firmayı bu hesapla açarsınız.`
            : `Merhaba ${invite.ownerName}, birkaç bilgiyle firmanızın hesabı hazır olur.`
          : problem === "gone"
            ? "Davet kabul edilmiş, iptal edilmiş ya da süresi dolmuş olabilir. Yeni bir davet için sizi davet eden kişiye ya da destek@motivera.app adresine yazın."
            : undefined
      }
      footer={`© ${new Date().getFullYear()} Motivera`}
    >
      {invite ? (
        <InviteForm key={String(invite.hasAccount)} token={token} invite={invite} reload={load} />
      ) : problem === "gone" ? (
        <p className="text-sm">
          Daveti kabul ettiyseniz{" "}
          <Link to="/" className={linkClass}>
            giriş yapın
          </Link>
          .
        </p>
      ) : problem ? (
        <>
          <Alert>
            {problem === "offline"
              ? OFFLINE
              : "Davetiniz şu an yüklenemedi. Birkaç dakika sonra tekrar deneyin."}
          </Alert>
          <Button className="self-start" variant="secondary" onClick={() => void load()}>
            Yeniden dene
          </Button>
        </>
      ) : (
        <p role="status" className="text-sm text-foreground-muted">
          Davetiniz yükleniyor…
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
        state: error ? { notice: "Firmanız açıldı. E-postanız ve şifrenizle giriş yapın." } : null,
      });
    }
    turnstile.current?.reset();
    setBusy(false);
    // Cancelled, or an account was opened meanwhile: the page shows how things are now.
    if (data.error === "not_found" || data.error === "account_exists") return reload();
    if (data.fields) return fail(data.fields);
    if (data.error === "invalid_credentials") return fail({ password: "Şifre hatalı" });
    fail({
      form:
        data.error === "in_use"
          ? invite.hasPhone
            ? "Bu hesapla ya da e-posta alan adıyla daha önce bir firma açılmış. İkinci bir firma için destek@motivera.app adresine yazın."
            : "Bu telefon numarası ya da e-posta alan adı başka bir firma hesabında kayıtlı. Başka bir numara yazın ya da destek@motivera.app adresine yazın."
          : data.error === "locked" && data.until
            ? `Çok sayıda hatalı deneme yapıldı. ${timeFmt.format(new Date(data.until))} saatinden sonra tekrar deneyin ya da şifrenizi sıfırlayın.`
            : data.error === "email_not_confirmed"
              ? "Hesabınızın e-posta adresi henüz doğrulanmadı. Gelen kutunuzdaki doğrulama bağlantısına tıklayıp bu sayfaya dönün."
              : data.error === "rate_limited"
                ? "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin."
                : status === 0
                  ? OFFLINE
                  : "Firmanız açılamadı. Lütfen tekrar deneyin.",
    });
  }

  const phone = !invite.hasPhone && (
    <Field
      label="Cep telefonu"
      hint="Yalnızca Türkiye (+90). Mobil uygulamaya bu numarayla girersiniz."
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
    <Field label="Unvanınız" error={errors.title}>
      {(p) => (
        <Choice
          {...p}
          value={form.title}
          onChange={(v) => set("title", v)}
          options={SIGNUP_TITLES}
          placeholder="Seçin"
        />
      )}
    </Field>
  );
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-9">
      <Fieldset legend="Sizin bilgileriniz">
        {!invite.hasAccount && (
          <Field label="Ad soyad" error={errors.fullName}>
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
        <Field label="E-posta" hint="Davet bu adrese gönderildi; panele bununla girersiniz.">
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
          label={invite.hasAccount ? "Motivera şifreniz" : "Şifre"}
          hint={
            invite.hasAccount
              ? "Bu adresle kullandığınız mevcut şifre."
              : "En az 10 karakter; büyük harf, küçük harf ve rakam içersin."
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
            Şifremi unuttum
          </Link>
        )}
      </Fieldset>

      <Fieldset legend="Firmanız">
        <div className="flex flex-col gap-0.5 rounded-card bg-surface px-4 py-3 ring-1 ring-border/70 sm:col-span-2">
          <span className="font-medium [overflow-wrap:anywhere]">{invite.companyName}</span>
          <span className="font-mono text-sm text-foreground-muted [overflow-wrap:anywhere]">
            panel.motivera.app/{invite.slug}
          </span>
          <span className="text-[0.8125rem] text-foreground-muted">
            İkisini de panelinizden daha sonra değiştirebilirsiniz.
          </span>
        </div>
        <Field label="Çalışan sayısı" error={errors.employeeRange}>
          {(p) => (
            <Choice
              {...p}
              value={form.employeeRange}
              onChange={(v) => set("employeeRange", v)}
              options={EMPLOYEE_RANGES}
              placeholder="Seçin"
            />
          )}
        </Field>
        <Field label="Sektör" error={errors.sector}>
          {(p) => (
            <Choice
              {...p}
              value={form.sector}
              onChange={(v) => set("sector", v)}
              options={SECTORS}
              placeholder="Seçin"
            />
          )}
        </Field>
      </Fieldset>

      <Fieldset legend="Onaylar">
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
              {errors.turnstileToken}
            </p>
          )}
        </div>
      </Fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {errors.form && <Alert>{errors.form}</Alert>}
        <Button type="submit" size="lg" disabled={busy} className="w-full sm:w-auto sm:self-start">
          {busy ? "Firmanız açılıyor…" : "Daveti kabul et ve başla"}
        </Button>
      </div>
    </form>
  );
}
