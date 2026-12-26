import { t, rich } from "@motivera/ui/i18n";
import { AuthShell } from "@motivera/ui";
import { Link } from "react-router";
import { Logo } from "../lib/logo";
import { PanelLanguage } from "../lib/language";
import { SITE_URL } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { SignupForm } from "./signup-form";

const open = import.meta.env.VITE_SIGNUP_OPEN === "true";

const STEPS = [
  t("E-posta adresinize bir doğrulama bağlantısı gönderiyoruz."),
  t(
    "Doğruladıktan sonra firmanızın paneli açılıyor. Sonraki girişlerde panel.motivera.app adresi yeterli.",
  ),
  t("Kurulum sihirbazı logo, departman ve ilk akışı birlikte tanımlamanıza yardım ediyor."),
];

/** /kayit — opens a trial tenant (doc §14.1). */
export function SignupPage() {
  return (
    <AuthShell
      wide
      logo={
        <a href={SITE_URL} aria-label={t("Motivera ana sayfa")} className="inline-block">
          <Logo className="h-7 w-auto" />
        </a>
      }
      eyebrow={t("14 gün ücretsiz · Kredi kartı gerekmez")}
      title={t("Firmanızın İK süreçlerini deneyin")}
      description={t(
        "Deneme süresince tüm modüller açık; fatura bilgileri yalnızca ödeme adımında sorulur.",
      )}
      footer={
        <>
          © {new Date().getFullYear()} Motivera ·{" "}
          <a href={`${SITE_URL}/kvkk-aydinlatma`} className="hover:text-foreground">
            {t("KVKK")}
          </a>{" "}
          ·{" "}
          <a href={`${SITE_URL}/kullanim-kosullari`} className="hover:text-foreground">
            {t("Kullanım koşulları")}
          </a>
        </>
      }
    >
      <section aria-labelledby="signup-heading" className="flex flex-col gap-8">
        <PanelLanguage className="self-end" />
        <h2 id="signup-heading" className="sr-only">
          {t("Kayıt formu")}
        </h2>
        {open ? (
          <SignupForm />
        ) : (
          <p className="rounded-card bg-accent-soft/50 p-5 text-[0.9375rem] ring-1 ring-primary/15">
            {rich(
              "Kayıtlar çok yakında açılıyor. Erken erişim için {mail} adresine yazabilirsiniz.",
              {
                mail: (
                  <a
                    className="font-medium text-primary underline underline-offset-4"
                    href="mailto:destek@motivera.app"
                  >
                    destek@motivera.app
                  </a>
                ),
              },
            )}
          </p>
        )}
        <p className="text-sm text-foreground-muted">
          {t("Zaten hesabınız var mı?")}{" "}
          <Link to="/" className={linkClass}>
            {t("Giriş yapın")}
          </Link>
        </p>
        <div className="flex flex-col gap-3 rounded-card bg-surface p-5 ring-1 ring-border/70">
          <h3 className="text-sm font-semibold">{t("Sonra ne olacak?")}</h3>
          <ol className="flex flex-col gap-2.5">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-3 text-sm text-foreground-muted">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-[0.6875rem] font-semibold text-primary">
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
