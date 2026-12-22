import { Button } from "@motivera/ui";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-end gap-8 px-6 pb-24">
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
