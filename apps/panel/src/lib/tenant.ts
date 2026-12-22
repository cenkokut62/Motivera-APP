import { useEffect, useState } from "react";
import { BFF_URL, supabase } from "./supabase";

/** Tenant name for the e-mail link pages: string, null (no such tenant) or undefined (loading / offline). */
export function useTenantName(slug: string | undefined) {
  const [name, setName] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!slug) return setName(null);
    const ctrl = new AbortController();
    fetch(`${BFF_URL}/v1/tenants/${encodeURIComponent(slug)}/public`, { signal: ctrl.signal })
      .then(async (res) => {
        if (res.status === 404) return setName(null);
        if (res.ok) setName(((await res.json()) as { name: string }).name);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [slug]);
  return name;
}

/**
 * Same page under the firm's current address when it moved (docs §3): null when it did not, undefined when the
 * lookup failed. `path` starts with the old address: "/eski-adres/onaylar?kayit=1".
 */
export async function movedPath(path: string): Promise<string | null | undefined> {
  const old = path.split(/[/?#]/)[1] ?? "";
  const { data, error } = await supabase.rpc("moved_panel", { p_slug: old });
  if (error) return undefined;
  return data ? `/${data as string}${path.slice(old.length + 1)}` : null;
}

/** Signed URL of a firm logo; undefined without one. */
export async function logoUrl(path: string | null | undefined) {
  if (!path) return undefined;
  const { data } = await supabase.storage.from("logos").createSignedUrl(path, 3600);
  return data?.signedUrl;
}

export type PanelTenant = { slug: string; name: string };

/** Tenants whose panel the signed-in person may open; null when the lookup failed. */
export async function myPanels(): Promise<PanelTenant[] | null> {
  const { data, error } = await supabase
    .from("tenants")
    .select("slug, name")
    .order("name")
    .returns<PanelTenant[]>();
  if (error) return null;
  // RLS lists every membership; only those with panel.access open (CLAUDE.md rule 5).
  const checks = await Promise.all(
    data.map((t) => supabase.rpc("panel_access", { p_slug: t.slug }).maybeSingle()),
  );
  if (checks.some((c) => c.error)) return null;
  return data.filter((_, i) => checks[i]!.data);
}
