import { Button } from "@motivera/ui";

// Who the site belongs to, for search engines. No ratings or prices until there are real ones.
const ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Motivera",
  legalName: "Cera Bilgi ve İletişim Hizmetleri Limited Şirketi",
  url: "https://motivera.app",
  logo: "https://motivera.app/motivera-logo-on-light.svg",
  email: "hello@motivera.app",
  telephone: "+908504500712",
};

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-end gap-8 px-6 pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(ORGANIZATION) }}
      />
      <img src="/motivera-logo-on-light.svg" alt="Motivera" className="h-9 w-auto self-start" />
      <h1 className="font-heading text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
        İzin, avans ve onaylar
        <br />
        kâğıt beklemeden.
      </h1>
      <p className="max-w-prose text-lg text-foreground-muted">
        Motivera hazırlanıyor. Firmanızın kendi kurallarıyla çalışan süreçler, 2027 başında.
      </p>
      <nav aria-label="Hesap" className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button asChild size="lg">
          <a href="https://panel.motivera.app/kayit">Ücretsiz dene</a>
        </Button>
        <a
          href="https://panel.motivera.app"
          className="py-2 font-medium text-primary underline-offset-4 hover:underline"
        >
          Giriş yap
        </a>
      </nav>
    </main>
  );
}
