import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import logo from "../../../../brand/motivera-logo-on-light.svg";
import { supabase } from "../lib/supabase";

type Access = { tenantName: string; email: string };

/** /:slug — signed-in panel. Checks panel.access on every load (doc §5); without it the session ends. */
export function TenantHome() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [access, setAccess] = useState<Access | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return navigate(`/${slug}/giris`, { replace: true });
      const { data, error } = await supabase
        .rpc("panel_access", { p_slug: slug })
        .maybeSingle<{ tenant_id: string; tenant_name: string }>();
      if (cancelled) return;
      if (error || !data) {
        if (!error) await supabase.auth.signOut();
        return navigate(`/${slug}/giris`, {
          replace: true,
          state: error ? undefined : { notice: "Bu firmanın paneline giriş yetkiniz yok." },
        });
      }
      setAccess({ tenantName: data.tenant_name, email: auth.session.user.email ?? "" });
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, navigate]);

  async function signOut() {
    await supabase.auth.signOut();
    navigate(`/${slug}/giris`, { replace: true, state: { notice: "Çıkış yaptınız." } });
  }

  if (!access)
    return (
      <p role="status" className="sr-only">
        Yükleniyor
      </p>
    );

  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center justify-between gap-4 border-b border-border px-6">
        <div className="flex min-w-0 items-center gap-4">
          <img src={logo} alt="Motivera" className="h-6 w-auto" />
          <span className="truncate border-l border-border pl-4 text-sm font-medium">
            {access.tenantName}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden text-sm text-foreground-muted sm:inline">{access.email}</span>
          <button
            type="button"
            onClick={signOut}
            className="h-9 rounded-control border border-border-strong px-3 text-sm font-medium hover:bg-surface-muted"
          >
            Çıkış yap
          </button>
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-12">
        <h1 className="font-heading text-[28px] font-semibold tracking-tight">Hoş geldiniz</h1>
        <p className="text-base text-foreground-muted">
          Yetkililer ve roller ekranları sıradaki sürümde bu panele eklenecek.
        </p>
      </main>
    </div>
  );
}
