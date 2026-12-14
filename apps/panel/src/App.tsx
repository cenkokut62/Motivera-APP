import logo from "../../../brand/motivera-logo-on-light.svg";

export function App() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-6">
      <img src={logo} alt="Motivera" className="h-8 w-auto self-start" />
      <div className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Firma paneli</h1>
        <p className="text-foreground-muted">
          Firma yetkilileri izin, avans ve personel süreçlerini buradan yönetecek.
        </p>
      </div>
      <p className="border-l-2 border-primary pl-3 font-mono text-sm text-foreground-muted">
        Kurulum aşamasında
      </p>
    </main>
  );
}
