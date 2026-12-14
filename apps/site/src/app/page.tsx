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
    </main>
  );
}
