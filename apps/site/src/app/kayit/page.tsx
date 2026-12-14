import type { Metadata } from "next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "14 gün ücretsiz deneyin · Motivera",
  description: "Firmanız için Motivera hesabı açın. Kredi kartı gerekmez.",
};

const open = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true";

export default function SignupPage() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-6xl grid-cols-1 gap-12 px-6 py-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20 lg:py-20">
      <section className="flex flex-col gap-8 lg:sticky lg:top-20 lg:self-start">
        <a href="/" className="self-start">
          <img src="/motivera-logo-on-light.svg" alt="Motivera ana sayfa" className="h-8 w-auto" />
        </a>
        <div className="flex flex-col gap-4">
          <h1 className="font-heading text-4xl font-semibold leading-[1.15] tracking-tight sm:text-5xl">
            Firmanızın İK süreçlerini 14 gün ücretsiz deneyin.
          </h1>
          <p className="max-w-prose text-lg text-foreground-muted">
            Kredi kartı istemiyoruz. Deneme süresince tüm modüller açık; fatura bilgileri yalnızca
            ödeme adımında sorulur.
          </p>
        </div>
        <div className="flex flex-col gap-3 border-t border-border pt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground-muted">
            Sonra ne olacak?
          </h2>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-base text-foreground marker:font-mono marker:text-foreground-muted">
            <li>E-posta adresinize bir doğrulama bağlantısı gönderiyoruz.</li>
            <li>Doğruladıktan sonra firmanıza özel panel adresinden giriş yapıyorsunuz.</li>
            <li>
              Kurulum sihirbazı logo, departman ve rolleri birlikte tanımlamanıza yardım ediyor.
            </li>
          </ol>
        </div>
      </section>

      <section aria-labelledby="signup-heading" className="flex flex-col gap-6">
        <h2 id="signup-heading" className="sr-only">
          Kayıt formu
        </h2>
        {open ? (
          <SignupForm />
        ) : (
          <p className="rounded-card border border-border bg-surface p-6 text-base">
            Kayıtlar çok yakında açılıyor. Erken erişim için{" "}
            <a
              className="font-medium text-primary underline underline-offset-4"
              href="mailto:destek@motivera.app"
            >
              destek@motivera.app
            </a>{" "}
            adresine yazabilirsiniz.
          </p>
        )}
      </section>
    </main>
  );
}
