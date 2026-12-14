"use client";

import {
  EMPLOYEE_RANGES,
  REFERRAL_SOURCES,
  SECTORS,
  SIGNUP_TITLES,
  type SignupInput,
  signupSchema,
  suggestTenantSlug,
} from "@motivera/shared";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL ?? "https://api.motivera.app";
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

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

const inputClass =
  "h-11 w-full rounded-control border border-border-strong bg-background px-3 text-base text-foreground " +
  "placeholder:text-foreground-muted aria-[invalid=true]:border-danger";

export function SignupForm() {
  const [form, setForm] = useState<Form>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugStatus, setSlugStatus] = useState<"idle" | "checking" | "free" | "taken">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  // Turnstile (doc §16). Loaded only on this page; Cloudflare sees the visitor IP (KVKK note in doc §17).
  useEffect(() => {
    const render = () => {
      if (!window.turnstile || !turnstileRef.current || widgetId.current) return;
      widgetId.current = window.turnstile.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        language: "tr",
        callback: (token: string) => set("turnstileToken", token),
        "expired-callback": () => set("turnstileToken", ""),
      });
    };
    if (window.turnstile) return render();
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = render;
    document.head.appendChild(script);
  }, []);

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
      document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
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
        setErrors({ form: "Çok fazla deneme yapıldı. Lütfen bir saat sonra tekrar deneyin." });
      else if (data.fields) setErrors(data.fields);
      else setErrors({ form: data.message ?? "Kayıt tamamlanamadı. Lütfen tekrar deneyin." });
    } catch {
      setErrors({
        form: "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
      });
    } finally {
      setSubmitting(false);
      // Turnstile tokens are single-use.
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
      set("turnstileToken", "");
    }
  }

  if (doneEmail) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-card border border-border bg-surface p-8"
      >
        <h3 className="font-heading text-2xl font-semibold tracking-tight">
          E-postanızı kontrol edin
        </h3>
        <p className="text-base text-foreground-muted">
          <span className="font-medium text-foreground">{doneEmail}</span> adresine bir doğrulama
          bağlantısı gönderdik. Bağlantı 1 saat geçerli. Gelen kutunuzda yoksa istenmeyen e-postalar
          klasörüne bakın.
        </p>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-10">
      <Fieldset legend="Sizin bilgileriniz">
        <Field label="Ad soyad" error={errors.fullName}>
          {(p) => (
            <input
              {...p}
              autoComplete="name"
              className={inputClass}
              value={form.fullName}
              onChange={(e) => set("fullName", e.target.value)}
            />
          )}
        </Field>
        <Field label="Unvanınız" error={errors.title}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
            >
              <option value="">Seçin</option>
              {Object.entries(SIGNUP_TITLES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="İş e-postası"
          hint="Doğrulama bağlantısını buraya göndereceğiz."
          error={errors.email}
        >
          {(p) => (
            <input
              {...p}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="ayse.demir@firmaniz.com.tr"
              className={inputClass}
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Cep telefonu"
          hint="Yalnızca Türkiye (+90). İlk girişte SMS ile doğrulanır."
          error={errors.phone}
        >
          {(p) => (
            <input
              {...p}
              type="tel"
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="0532 123 45 67"
              className={inputClass}
              value={form.phone}
              onChange={(e) => set("phone", e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Şifre"
          hint="En az 10 karakter; büyük harf, küçük harf ve rakam içersin."
          error={errors.password}
          wide
        >
          {(p) => (
            <input
              {...p}
              type="password"
              autoComplete="new-password"
              className={inputClass}
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
            />
          )}
        </Field>
      </Fieldset>

      <Fieldset legend="Firmanız">
        <Field label="Firma adı" error={errors.companyName} wide>
          {(p) => (
            <input
              {...p}
              autoComplete="organization"
              placeholder="Demir Lojistik A.Ş."
              className={inputClass}
              value={form.companyName}
              onChange={(e) => set("companyName", e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Panel adresi"
          hint={
            slugStatus === "checking"
              ? "Kontrol ediliyor…"
              : slugStatus === "free"
                ? "Bu adres kullanılabilir."
                : "Küçük harf, rakam ve tire. Daha sonra değiştirilebilir."
          }
          error={errors.slug}
          wide
        >
          {(p) => (
            <div className="flex h-11 items-stretch overflow-hidden rounded-control border border-border-strong focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring has-[[aria-invalid=true]]:border-danger">
              <span className="flex items-center border-r border-border bg-surface-muted px-3 font-mono text-sm text-foreground-muted">
                panel.motivera.app/
              </span>
              <input
                {...p}
                spellCheck={false}
                autoCapitalize="none"
                className="min-w-0 flex-1 bg-background px-3 font-mono text-base text-foreground outline-none"
                value={form.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  set("slug", e.target.value.toLowerCase());
                }}
              />
            </div>
          )}
        </Field>
        <Field label="Çalışan sayısı" error={errors.employeeRange}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={form.employeeRange}
              onChange={(e) => set("employeeRange", e.target.value)}
            >
              <option value="">Seçin</option>
              {Object.entries(EMPLOYEE_RANGES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Sektör" error={errors.sector}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={form.sector}
              onChange={(e) => set("sector", e.target.value)}
            >
              <option value="">Seçin</option>
              {Object.entries(SECTORS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Fieldset>

      <Fieldset legend="Son adım">
        <Field label="Bizi nereden duydunuz? (isteğe bağlı)" error={errors.referralSource} wide>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={form.referralSource}
              onChange={(e) => set("referralSource", e.target.value)}
            >
              <option value="">Seçmek istemiyorum</option>
              {Object.entries(REFERRAL_SOURCES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>

        <div className="flex flex-col gap-4 sm:col-span-2">
          <Check
            checked={form.acceptTerms}
            onChange={(v) => set("acceptTerms", v)}
            error={errors.acceptTerms}
          >
            <a
              href="/kullanim-kosullari"
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              Kullanım Koşulları
            </a>
            &apos;nı okudum, kabul ediyorum.
          </Check>
          {/* KVKK notice is informational only: never bundled into an "accept" checkbox. */}
          <p className="text-sm text-foreground-muted">
            Kişisel verilerinizin nasıl işlendiği{" "}
            <a
              href="/kvkk-aydinlatma"
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              KVKK Aydınlatma Metni
            </a>
            &apos;nde, çerez kullanımı{" "}
            <a
              href="/cerez-politikasi"
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              Çerez Politikası
            </a>
            &apos;nda anlatılır.
          </p>
          <Check checked={form.marketingConsent} onChange={(v) => set("marketingConsent", v)}>
            Motivera&apos;dan ürün haberleri ve kampanyalarla ilgili ticari ileti almak istiyorum.
            (İsteğe bağlı, istediğiniz zaman vazgeçebilirsiniz.)
          </Check>
        </div>

        {/* Honeypot (doc §16): off-screen, skipped by keyboard and screen readers. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Web sitesi
            <input
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <div ref={turnstileRef} className="min-h-[65px]" />
          {errors.turnstileToken && <p className="text-sm text-danger">{errors.turnstileToken}</p>}
        </div>
      </Fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {errors.form && (
          <p role="alert" className="text-base text-danger">
            {errors.form}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="h-12 self-start rounded-control bg-primary px-6 text-base font-semibold text-on-primary transition-colors duration-(--duration-micro) hover:bg-primary-hover disabled:opacity-60"
        >
          {submitting ? "Hesabınız açılıyor…" : "Ücretsiz denemeyi başlat"}
        </button>
        <p className="text-sm text-foreground-muted">
          Zaten hesabınız var mı? Firmanızın panel adresinden giriş yapın.
        </p>
      </div>
    </form>
  );
}

function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
      <legend className="mb-4 font-heading text-xl font-semibold tracking-tight">{legend}</legend>
      {children}
    </fieldset>
  );
}

type FieldProps = { id: string; "aria-invalid": boolean; "aria-describedby"?: string };

function Field({
  label,
  hint,
  error,
  wide,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  wide?: boolean;
  children: (props: FieldProps) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-foreground-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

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
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-1 size-4 shrink-0 accent-primary"
        />
        <label htmlFor={id} className="text-base leading-normal text-foreground">
          {children}
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="pl-7 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
