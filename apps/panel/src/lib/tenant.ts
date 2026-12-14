import { useEffect, useState } from "react";
import { BFF_URL } from "./supabase";

/** Tenant name for the sign-in pages: string, null (no such tenant) or undefined (loading / offline). */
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
