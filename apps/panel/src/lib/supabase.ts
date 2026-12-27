import { type Session, type User, createClient } from "@supabase/supabase-js";
import { storedLocale } from "@motivera/ui/i18n";
import { translatingFetch } from "./server-language";
import { supportMode } from "./support-mode";

// Publishable key only (CLAUDE.md rule 3). The session lives in localStorage (cookie policy lists the key).
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    // A new language reloads the page, so reading it once is enough.
    global: { fetch: translatingFetch(storedLocale()) },
    // Browsers slow the timers of hidden tabs; the heartbeat runs in a worker so messages still arrive (and ring).
    realtime: { worker: true },
    ...(supportMode
      ? // The handed-over token alone: no refresh token, and supabase.auth is closed (use currentSession).
        { accessToken: () => Promise.resolve(supportMode!.token) }
      : // E-mail links carry a token_hash that a page verifies on a click, never a session in the URL.
        { auth: { detectSessionInUrl: false } }),
  },
);

/** The signed-in person and their token; in a support session both come from the handed-over token. */
export async function currentSession(): Promise<Pick<Session, "access_token" | "user"> | null> {
  if (!supportMode) return (await supabase.auth.getSession()).data.session;
  const body = supportMode.token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const claims = JSON.parse(new TextDecoder().decode(bytes)) as User & { sub: string };
  return { access_token: supportMode.token, user: { ...claims, id: claims.sub } };
}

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
