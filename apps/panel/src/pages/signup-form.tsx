import { t, rich } from "@motivera/ui/i18n";
import {
  EMPLOYEE_RANGES,
  REFERRAL_SOURCES,
  SECTORS,
  SIGNUP_TITLES,
  type SignupInput,
  signupSchema,
  suggestTenantSlug,
} from "@motivera/shared";
import {
  Alert,
  Button,
  Checkbox,
  Field,
  type FieldControlProps,
  Input,
  PhoneInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Turnstile,
  type TurnstileHandle,
} from "@motivera/ui";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { BFF_URL, SITE_URL, TURNSTILE_SITE_KEY } from "../lib/supabase";

type Form = Omit<
  SignupInput,
  "acceptTerms" | "employeeRange" | "sector" | "title" | "referralSource"
> & {
  acceptTerms: boolean;
  employeeRange: string;
  sector: string;
  title: string;
  referralSource: string;
};
type Errors = Partial<Record<keyof Form | "form", string>>;

const empty: Form = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  companyName: "",
  slug: "",
  employeeRange: "",
  sector: "",
  title: "",
  referralSource: "",
  acceptTerms: false,
  marketingConsent: false,
  turnstileToken: "",
  website: "",
};

export function SignupForm() {
  const [form, setForm] = useState<Form>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugStatus, setSlugStatus] = useState<"idle" | "checking" | "free" | "taken">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const turnstile = useRef<TurnstileHandle>(null);
  const focusFirstError = useFocusFirstError();

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  // Not set(): the reset after a failed submit would clear the server's message.
  const onToken = (token: string) => {
    setForm((f) => ({ ...f, turnstileToken: token }));
    if (token) setErrors((e) => ({ ...e, turnstileToken: undefined }));
  };

  // Slug follows the company name until the user edits it, then availability is checked.
  useEffect(() => {
    if (!slugTouched)
      setForm((f) => ({
        ...f,
        slug: f.companyName.trim() ? suggestTenantSlug(f.companyName) : "",
      }));
  }, [form.companyName, slugTouched]);

  useEffect(() => {
    if (!form.slug) return setSlugStatus("idle");
    setSlugStatus("checking");
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `${BFF_URL}/v1/signup/slug-available?slug=${encodeURIComponent(form.slug)}`,
          {
            signal: ctrl.signal,
          },
        );
        const data = (await res.json()) as { available?: boolean; reason?: string };
        setSlugStatus(data.available ? "free" : "taken");
        if (!data.available && data.reason) setErrors((e) => ({ ...e, slug: data.reason }));
      } catch {
        setSlugStatus("idle"); // the submit still validates on the server
      }
    }, 400);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [form.slug]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = signupSchema.safeParse({
      ...form,
      referralSource: form.referralSource || undefined,
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as keyof Form] ??= issue.message;
      setErrors(next);
      focusFirstError();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${BFF_URL}/v1/signup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, referralSource: form.referralSource || undefined }),
      });
      if (res.status === 201) return setDoneEmail(parsed.data.email);
      const data = (await res.json().catch(() => ({}))) as { fields?: Errors; message?: string };
      if (res.status === 429)
        setErrors({ form: t("Çok fazla deneme yapıldı. Lütfen bir saat sonra tekrar deneyin.") });
      else if (data.fields) setErrors(data.fields);
      else setErrors({ form: data.message ?? t("Kayıt tamamlanamadı. Lütfen tekrar deneyin.") });
    } catch {
      setErrors({
        form: t("Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin."),
      });
    } finally {
      setSubmitting(false);
      turnstile.current?.reset();
      focusFirstError();
    }
  }

  if (doneEmail) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-card bg-accent-soft/50 p-6 ring-1 ring-primary/15"
      >
        <h3 className="font-heading text-2xl font-semibold tracking-tight">
          {t("E-postanızı kontrol edin")}
        </h3>
        <p className="text-base text-foreground-muted">
          {rich(
            "{email} adresine bir doğrulama bağlantısı gönderdik. Bağlantı 1 saat geçerli. Gelen kutunuzda yoksa istenmeyen e-postalar klasörüne bakın.",
            { email: <span className="font-medium text-foreground">{doneEmail}</span> },
          )}
        </p>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-9">
      <Fieldset legend={t("Sizin bilgileriniz")}>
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
        <Field
          label={t("İş e-postası")}
          hint={t("Doğrulama bağlantısını buraya göndereceğiz.")}
          error={errors.email}
        >
          {(p) => (
            <Input
              {...p}
              size="lg"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={t("ayse.demir@firmaniz.com.tr")}
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("Cep telefonu")}
          hint={t("Yalnızca Türkiye (+90). İlk girişte SMS ile doğrulanır.")}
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
        <Field
          label={t("Şifre")}
          hint={t("En az 10 karakter; büyük harf, küçük harf ve rakam içersin.")}
          error={errors.password}
          className="sm:col-span-2"
        >
          {(p) => (
            <Input
              {...p}
              size="lg"
              type="password"
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
            />
          )}
        </Field>
      </Fieldset>

      <Fieldset legend={t("Firmanız")}>
        <Field label={t("Firma adı")} error={errors.companyName} className="sm:col-span-2">
          {(p) => (
            <Input
              {...p}
              size="lg"
              autoComplete="organization"
              placeholder={t("Demir Lojistik A.Ş.")}
              value={form.companyName}
              onChange={(e) => set("companyName", e.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("Panel adresi")}
          hint={
            slugStatus === "checking"
              ? t("Kontrol ediliyor…")
              : slugStatus === "free"
                ? t("Bu adres kullanılabilir.")
                : t("Küçük harf, rakam ve tire. Daha sonra değiştirilebilir.")
          }
          error={errors.slug}
          className="sm:col-span-2"
        >
          {(p) => (
            <div className="flex h-12 items-stretch overflow-hidden rounded-control bg-background shadow-(--shadow-control) ring-1 ring-border-input ring-inset focus-within:ring-2 focus-within:ring-primary/70 has-[[aria-invalid=true]]:ring-danger/70">
              <span className="flex items-center border-r border-border-input bg-surface px-3.5 font-mono text-sm text-foreground-muted">
                {t("panel.motivera.app/")}
              </span>
              <input
                {...p}
                spellCheck={false}
                autoCapitalize="none"
                className="min-w-0 flex-1 bg-transparent px-3.5 font-mono text-base text-foreground outline-none"
                value={form.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set("slug", e.target.value.toLowerCase());
                }}
              />
            </div>
          )}
        </Field>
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

      <Fieldset legend={t("Son adım")}>
        <Field
          label={t("Bizi nereden duydunuz? (isteğe bağlı)")}
          error={errors.referralSource}
          className="sm:col-span-2"
        >
          {(p) => (
            <Choice
              {...p}
              value={form.referralSource}
              onChange={(v) => set("referralSource", v)}
              options={REFERRAL_SOURCES}
              placeholder={t("Seçmek istemiyorum")}
            />
          )}
        </Field>

        <Consents
          terms={form.acceptTerms}
          onTerms={(v) => set("acceptTerms", v)}
          termsError={errors.acceptTerms}
          marketing={form.marketingConsent}
          onMarketing={(v) => set("marketingConsent", v)}
        />

        {/* Honeypot (doc §16): off-screen, skipped by keyboard and screen readers. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            {t("Web sitesi")}
            <input
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={onToken} />
          {errors.turnstileToken && (
            <p role="alert" className="text-sm text-danger">
              {t(errors.turnstileToken)}
            </p>
          )}
        </div>
      </Fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {errors.form && <Alert>{t(errors.form)}</Alert>}
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="w-full sm:w-auto sm:self-start"
        >
          {submitting ? t("Hesabınız açılıyor…") : t("Ücretsiz denemeyi başlat")}
        </Button>
      </div>
    </form>
  );
}

/** After a failed submit: moves to the first error once it has rendered. */
export function useFocusFirstError() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!tick) return;
    const field = document.querySelector<HTMLElement>("form [aria-invalid=true]");
    if (field) return field.focus();
    document.querySelector("form [role=alert]")?.scrollIntoView({ block: "center" });
  }, [tick]);
  return () => setTick((t) => t + 1);
}

/** What an owner agrees to when a firm opens (doc §14.1, §17); the same words in both forms. */
export function Consents({
  terms,
  onTerms,
  termsError,
  marketing,
  onMarketing,
}: {
  terms: boolean;
  onTerms: (v: boolean) => void;
  termsError?: string;
  marketing: boolean;
  onMarketing: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-4 sm:col-span-2">
      <Check checked={terms} onChange={onTerms} error={termsError}>
        {rich("{terms}'nı okudum, kabul ediyorum. Kullanım Koşulları, {dpa}'ni de kapsar.", {
          terms: (
            <a
              href={`${SITE_URL}/kullanim-kosullari`}
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              {t("Kullanım Koşulları")}
            </a>
          ),
          dpa: (
            <a
              href={`${SITE_URL}/veri-isleme-sozlesmesi`}
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              {t("Veri İşleme Sözleşmesi")}
            </a>
          ),
        })}
      </Check>
      {/* KVKK notice is informational only: never bundled into an "accept" checkbox. */}
      <p className="text-sm text-foreground-muted">
        {rich(
          "Kişisel verilerinizin nasıl işlendiği {notice}'nde, çerez kullanımı {cookies}'nda anlatılır.",
          {
            notice: (
              <a
                href={`${SITE_URL}/kvkk-aydinlatma`}
                target="_blank"
                className="font-medium text-primary underline underline-offset-4"
              >
                {t("KVKK Aydınlatma Metni")}
              </a>
            ),
            cookies: (
              <a
                href={`${SITE_URL}/cerez-politikasi`}
                target="_blank"
                className="font-medium text-primary underline underline-offset-4"
              >
                {t("Çerez Politikası")}
              </a>
            ),
          },
        )}
      </p>
      <Check checked={marketing} onChange={onMarketing}>
        {t(
          "Motivera'dan ürün haberleri ve kampanyalarla ilgili ticari ileti almak istiyorum. (İsteğe bağlı, istediğiniz zaman vazgeçebilirsiniz.)",
        )}
      </Check>
    </div>
  );
}

export function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
      <legend className="mb-4 font-heading text-lg font-semibold tracking-[-0.01em]">
        {legend}
      </legend>
      {children}
    </fieldset>
  );
}

export function Choice({
  value,
  onChange,
  options,
  placeholder,
  ...p
}: FieldControlProps & {
  value: string;
  onChange: (v: string) => void;
  options: Record<string, string>;
  placeholder: string;
}) {
  // Radix items cannot carry "", so NONE stands for clearing an optional choice ("" shows the placeholder).
  return (
    <Select value={value} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger {...p} size="lg">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {placeholder === t("Seçmek istemiyorum") && ( // i18n-shown
          <SelectItem value={NONE}>{placeholder}</SelectItem>
        )}
        {Object.entries(options).map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {t(l)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const NONE = "__none";

function Check({
  checked,
  onChange,
  error,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  error?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(v) => onChange(v === true)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5"
        />
        <label htmlFor={id} className="text-[0.9375rem] leading-normal text-foreground">
          {children}
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="pl-[1.875rem] text-[0.8125rem] font-medium text-danger">
          {t(error)}
        </p>
      )}
    </div>
  );
}
