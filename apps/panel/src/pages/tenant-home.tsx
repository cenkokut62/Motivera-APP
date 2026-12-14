import type { PermissionKey } from "@motivera/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router";
import logo from "../../../../brand/motivera-logo-on-light.svg";
import { PanelContext, type PanelState, useAccessChanges, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

const NAV: { to: string; label: string; permission?: PermissionKey }[] = [
  { to: "", label: "Genel bakış" },
  { to: "yetkililer", label: "Yetkililer", permission: "members.view" },
  { to: "roller", label: "Roller", permission: "roles.view" },
];

/**
 * /:slug/* — the signed-in panel. Checks panel.access on load and on every access change in the
 * tenant (doc §5: changes reach open sessions at once); without it the session ends.
 */
export function PanelLayout() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [panel, setPanel] = useState<PanelState | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getSession();
    if (!auth.session) return navigate(`/${slug}/giris`, { replace: true });
    const { data, error } = await supabase
      .rpc("panel_access", { p_slug: slug })
      .maybeSingle<{ tenant_id: string; tenant_name: string }>();
    if (error || !data) {
      if (!error) await supabase.auth.signOut();
      return navigate(`/${slug}/giris`, {
        replace: true,
        state: error ? undefined : { notice: "Bu firmanın paneline giriş yetkiniz yok." },
      });
    }
    const { data: keys } = await supabase.rpc("my_permissions", { p_tenant_id: data.tenant_id });
    setPanel((prev) => ({
      slug,
      tenantId: data.tenant_id,
      tenantName: data.tenant_name,
      userId: auth.session.user.id,
      email: auth.session.user.email ?? "",
      permissions: new Set((keys ?? []) as PermissionKey[]),
      revision: (prev?.revision ?? 0) + 1,
      refresh: () => void loadRef.current(),
    }));
  }, [slug, navigate]);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void load();
  }, [load]);
  useAccessChanges(panel?.tenantId, load);
  useEffect(() => setMenuOpen(false), [location.pathname]);

  async function signOut() {
    await supabase.auth.signOut();
    navigate(`/${slug}/giris`, { replace: true, state: { notice: "Çıkış yaptınız." } });
  }

  if (!panel)
    return (
      <p role="status" className="sr-only">
        Yükleniyor
      </p>
    );

  const nav = NAV.filter((item) => !item.permission || panel.permissions.has(item.permission));

  return (
    <PanelContext.Provider value={panel}>
      <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
        <header className="flex h-14 items-center justify-between border-b border-border px-4 md:hidden">
          <img src={logo} alt="Motivera" className="h-6 w-auto" />
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="panel-nav"
            onClick={() => setMenuOpen((v) => !v)}
            className="h-9 rounded-control border border-border-strong px-3 text-sm font-medium"
          >
            {menuOpen ? "Menüyü kapat" : "Menü"}
          </button>
        </header>

        <aside
          id="panel-nav"
          className={`${menuOpen ? "flex" : "hidden"} flex-col border-b border-border bg-surface md:sticky md:top-0 md:flex md:h-dvh md:border-r md:border-b-0`}
        >
          <div className="hidden h-14 items-center px-5 md:flex">
            <img src={logo} alt="Motivera" className="h-6 w-auto" />
          </div>
          <p className="truncate px-5 pt-4 pb-2 font-mono text-xs text-foreground-muted md:pt-2">
            {panel.tenantName}
          </p>
          <nav aria-label="Panel" className="flex flex-col gap-0.5 px-3">
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={`/${slug}${item.to ? `/${item.to}` : ""}`}
                end
                className={({ isActive }) =>
                  `flex h-9 items-center rounded-control px-2.5 text-sm transition-colors duration-(--duration-micro) ${
                    isActive
                      ? "bg-accent-soft font-semibold text-on-accent-soft"
                      : "text-foreground hover:bg-surface-muted"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto flex flex-col gap-2 border-t border-border px-5 py-4">
            <span className="truncate text-sm text-foreground-muted" title={panel.email}>
              {panel.email}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="self-start text-sm font-medium text-foreground underline-offset-4 hover:underline"
            >
              Çıkış yap
            </button>
          </div>
        </aside>

        <main className="min-w-0 px-4 py-8 md:px-10 md:py-10">
          <Outlet />
        </main>
      </div>
    </PanelContext.Provider>
  );
}

/** /:slug — start page until the dashboard modules arrive. */
export function TenantHome() {
  const panel = usePanel();
  return (
    <div className="flex max-w-2xl flex-col gap-2">
      <h1 className="font-heading text-[28px] font-semibold tracking-tight">Hoş geldiniz</h1>
      <p className="text-base text-foreground-muted">
        {panel.tenantName} paneli. İzin, avans ve talep modülleri eklendikçe burada özetlenecek.
      </p>
    </div>
  );
}
