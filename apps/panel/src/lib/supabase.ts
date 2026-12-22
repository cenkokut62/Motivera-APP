import { createClient } from "@supabase/supabase-js";

// Publishable key only (CLAUDE.md rule 3). The session lives in localStorage (cookie policy lists the key).
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  // E-mail links carry a token_hash that a page verifies on a click, never a session in the URL.
  { auth: { detectSessionInUrl: false } },
);

export const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "";

/** Legal texts live on the public site. */
export const SITE_URL = "https://motivera.app";

export const BFF_URL = import.meta.env.VITE_BFF_URL || "https://api.motivera.app";

/** POST to the BFF; network failures come back as { error: "network" }. */
export async function bffPost<T>(
  path: string,
  body: unknown,
  accessToken?: string,
): Promise<{ status: number; data: T }> {
  try {
    const res = await fetch(`${BFF_URL}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
  } catch {
    return { status: 0, data: { error: "network" } as T };
  }
}
