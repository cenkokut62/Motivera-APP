import { t } from "@motivera/ui/i18n";
import { useEffect, useState } from "react";
import { parseSupportMode, storeSupportMode } from "../lib/support-mode";

/**
 * /_destek — opened by HQ in a new tab. Tells the opener it is ready (no data, so any origin may read it) and
 * takes the session from it. A forged message gains nothing: the database checks the token on every request.
 */
export function SupportEntryPage() {
  const [failed, setFailed] = useState(!window.opener);

  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== opener || e.data?.type !== "support-session") return;
      const mode = parseSupportMode(e.data);
      if (!mode) return setFailed(true);
      storeSupportMode(mode);
      window.opener = null;
      // A full load: the Supabase client is built from the stored session.
      window.location.replace(`/${mode.slug}`);
    };
    window.addEventListener("message", onMessage);
    opener.postMessage({ type: "support-ready" }, "*");
    const timer = setTimeout(() => setFailed(true), 30_000);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="font-heading text-lg font-semibold">
        {failed ? t("Panele geçilemedi") : t("Panele geçiliyor")}
      </h1>
      <p role="status" className="text-sm text-foreground-muted">
        {failed
          ? t("Bu sekmeyi kapatın ve firmanın sayfasından yeniden girin.")
          : t("Destek oturumu açılıyor, bu sekmeyi kapatmayın.")}
      </p>
    </main>
  );
}
