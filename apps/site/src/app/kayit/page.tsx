import { AuthShell } from "@motivera/ui";
import type { Metadata } from "next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "14 gün ücretsiz deneyin · Motivera",
  description: "Firmanız için Motivera hesabı açın. Kredi kartı gerekmez.",
};

const open = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true";

const STEPS = [
  "E-posta adresinize bir doğrulama bağlantısı gönderiyoruz.",
  "Doğruladıktan sonra firmanıza özel panel adresinden giriş yapıyorsunuz.",
  "Kurulum sihirbazı logo, departman ve rolleri birlikte tanımlamanıza yardım ediyor.",
];

export default function SignupPage() {
  return (
    <AuthShell
      wide
      logo={
        <a href="/" className="inline-block">
          <img src="/motivera-logo-on-light.svg" alt="Motivera ana sayfa" className="h-7 w-auto" />
        </a>
      }
      eyebrow="14 gün ücretsiz · Kredi kartı gerekmez"
      title="Firmanızın İK süreçlerini deneyin"
      description="Deneme süresince tüm modüller açık; fatura bilgileri yalnızca ödeme adımında sorulur."
      footer={
        <>
          © {new Date().getFullYear()} Motivera ·{" "}
          <a href="/kvkk-aydinlatma" className="hover:text-foreground">
            KVKK
          </a>{" "}
          ·{" "}
          <a href="/kullanim-kosullari" className="hover:text-foreground">
            Kullanım koşulları
          </a>
        </>
      }
    >
      <section aria-labelledby="signup-heading" className="flex flex-col gap-8">
        <h2 id="signup-heading" className="sr-only">
          Kayıt formu
        </h2>
        {open ? (
          <SignupForm />
        ) : (
          <p className="rounded-card bg-accent-soft/50 p-5 text-[15px] ring-1 ring-primary/15">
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
        <div className="flex flex-col gap-3 rounded-card bg-surface p-5 ring-1 ring-border/70">
          <h3 className="text-sm font-semibold">Sonra ne olacak?</h3>
          <ol className="flex flex-col gap-2.5">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-3 text-sm text-foreground-muted">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-[11px] font-semibold text-primary">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </AuthShell>
  );
}
