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
} from "@motivera/ui";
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

export function SignupForm() {
  const [form, setForm] = useState<Form>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugStatus, setSlugStatus] = useState<"idle" | "checking" | "free" | "taken">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  // Bumped after a failed submit: move to the first error once it has rendered.
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (!focusTick) return;
    const field = document.querySelector<HTMLElement>("form [aria-invalid=true]");
    if (field) return field.focus();
    document.querySelector("form [role=alert]")?.scrollIntoView({ block: "center" });
  }, [focusTick]);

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
      setFocusTick((t) => t + 1);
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
      // Not set(): that clears errors, and the server's message must stay visible.
      setForm((f) => ({ ...f, turnstileToken: "" }));
      setFocusTick((t) => t + 1);
    }
  }

  if (doneEmail) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-card bg-accent-soft/50 p-6 ring-1 ring-primary/15"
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
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-9">
      <Fieldset legend="Sizin bilgileriniz">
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
        <Field
          label="İş e-postası"
          hint="Doğrulama bağlantısını buraya göndereceğiz."
          error={errors.email}
        >
          {(p) => (
            <Input
              {...p}
              size="lg"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="ayse.demir@firmaniz.com.tr"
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
          label="Şifre"
          hint="En az 10 karakter; büyük harf, küçük harf ve rakam içersin."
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

      <Fieldset legend="Firmanız">
        <Field label="Firma adı" error={errors.companyName} className="sm:col-span-2">
          {(p) => (
            <Input
              {...p}
              size="lg"
              autoComplete="organization"
              placeholder="Demir Lojistik A.Ş."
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
          className="sm:col-span-2"
        >
          {(p) => (
            <div className="flex h-12 items-stretch overflow-hidden rounded-control bg-background shadow-(--shadow-control) ring-1 ring-border-input ring-inset focus-within:ring-2 focus-within:ring-primary/70 has-[[aria-invalid=true]]:ring-danger/70">
              <span className="flex items-center border-r border-border-input bg-surface px-3.5 font-mono text-sm text-foreground-muted">
                panel.motivera.app/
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

      <Fieldset legend="Son adım">
        <Field
          label="Bizi nereden duydunuz? (isteğe bağlı)"
          error={errors.referralSource}
          className="sm:col-span-2"
        >
          {(p) => (
            <Choice
              {...p}
              value={form.referralSource}
              onChange={(v) => set("referralSource", v)}
              options={REFERRAL_SOURCES}
              placeholder="Seçmek istemiyorum"
            />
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
            &apos;nı okudum, kabul ediyorum. Kullanım Koşulları,{" "}
            <a
              href="/veri-isleme-sozlesmesi"
              target="_blank"
              className="font-medium text-primary underline underline-offset-4"
            >
              Veri İşleme Sözleşmesi
            </a>
            &apos;ni de kapsar.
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
          {errors.turnstileToken && (
            <p role="alert" className="text-sm text-danger">
              {errors.turnstileToken}
            </p>
          )}
        </div>
      </Fieldset>

      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {errors.form && <Alert>{errors.form}</Alert>}
        <Button
          type="submit"
          size="lg"
          disabled={submitting}
          className="w-full sm:w-auto sm:self-start"
        >
          {submitting ? "Hesabınız açılıyor…" : "Ücretsiz denemeyi başlat"}
        </Button>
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
      <legend className="mb-4 font-heading text-lg font-semibold tracking-[-0.01em]">
        {legend}
      </legend>
      {children}
    </fieldset>
  );
}

function Choice({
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
        {placeholder.startsWith("Seçmek") && <SelectItem value={NONE}>{placeholder}</SelectItem>}
        {Object.entries(options).map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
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
        <label htmlFor={id} className="text-[15px] leading-normal text-foreground">
          {children}
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="pl-[30px] text-[13px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
