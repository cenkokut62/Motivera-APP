import { t } from "@motivera/ui/i18n";
import { Button, toast } from "@motivera/ui";
import { Headphones } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { CLOSED_IN_SUPPORT, type SupportMode, pageOf } from "../lib/support-mode";

/** Always on screen during a support session: whose panel this is, how long it stays open, and the way out. */
export function SupportBar({
  mode,
  panel,
  onEnd,
}: {
  mode: SupportMode;
  panel: PanelState;
  onEnd: () => void;
}) {
  const { pathname } = useLocation();
  const left = () => Math.ceil((new Date(mode.endsAt).getTime() - Date.now()) / 60_000);
  const [minutes, setMinutes] = useState(left);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      const m = left();
      setMinutes(m);
      if (m <= 0) onEnd();
    }, 5_000);
    return () => clearInterval(timer);
  }, [mode, onEnd]);

  useEffect(() => {
    const { page, record } = pageOf(pathname);
    // Nothing was opened there, and the firm must not read that it was.
    if (CLOSED_IN_SUPPORT.has(page)) return;
    void supabase
      .rpc("support_page_view", { p_tenant_id: panel.tenantId, p_page: page, p_record_id: record })
      .then(({ error }) => {
        // The firm must see every page that was opened, so a missing record is not silent.
        if (error) toast.error(t("Sayfa kaydı yazılamadı. Bağlantınızı kontrol edin."));
      });
  }, [pathname, panel.tenantId]);

  async function end() {
    setBusy(true);
    const { error } = await supabase.rpc("end_support_session", { p_session_id: mode.sessionId });
    setBusy(false);
    if (error) return toast.error(t("Oturum bitirilemedi, tekrar deneyin."));
    onEnd();
  }

  return (
    <aside
      aria-label={t("Destek oturumu")}
      className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-2xl items-center gap-3 rounded-shell border border-warning/40 bg-background py-2.5 pr-2.5 pl-4 shadow-(--shadow-dialog)"
    >
      <Headphones aria-hidden className="size-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">
          {t("Destek oturumu: {name}", { name: panel.tenantName })}
        </span>
        <span className="block text-[0.8125rem] text-foreground-muted">
          {t("{count} dakika kaldı. Açtığınız sayfalar ve işlemleriniz firmaya görünür.", {
            count: minutes,
          })}
        </span>
      </p>
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void end()}>
        {busy ? t("Bitiriliyor…") : t("Oturumu bitir")}
      </Button>
    </aside>
  );
}

/** The session is over: nothing of the firm stays on screen. */
export function SupportEnded() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="font-heading text-lg font-semibold">{t("Destek oturumu bitti")}</h1>
      <p role="status" className="text-sm text-foreground-muted">
        {t(
          "Süre doldu, oturumu bitirdiniz ya da firma erişimi kapattı. Devam etmek için firmanın sayfasından yeni bir gerekçeyle girin. Bu sekmeyi kapatabilirsiniz.",
        )}
      </p>
    </main>
  );
}
