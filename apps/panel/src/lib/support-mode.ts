/**
 * Support session (doc §22.3): somebody of the Motivera team works in this firm's panel, in this tab only.
 * HQ hands over a short-lived access token through postMessage (pages/support-entry.tsx). It is kept in
 * sessionStorage, next to and apart from the person's own panel login. The database decides what it opens.
 */
export interface SupportMode {
  token: string;
  sessionId: string;
  slug: string;
  /** ISO time; the session is over then, whatever this tab does. */
  endsAt: string;
}

const KEY = "support-session";

/** The hand-over message, checked field by field: any page could have sent it. */
export function parseSupportMode(v: unknown): SupportMode | null {
  const m = (v ?? {}) as Partial<Record<keyof SupportMode, unknown>>;
  if (typeof m.token !== "string" || m.token.split(".").length !== 3) return null;
  if (typeof m.sessionId !== "string" || !/^[0-9a-f-]{36}$/.test(m.sessionId)) return null;
  if (typeof m.slug !== "string" || !/^[a-z0-9-]+$/.test(m.slug)) return null;
  if (typeof m.endsAt !== "string" || !(new Date(m.endsAt).getTime() > Date.now())) return null;
  return { token: m.token, sessionId: m.sessionId, slug: m.slug, endsAt: m.endsAt };
}

export function storeSupportMode(m: SupportMode) {
  sessionStorage.setItem(KEY, JSON.stringify(m));
}

export function clearSupportMode() {
  sessionStorage.removeItem(KEY);
}

function read(): SupportMode | null {
  try {
    const mode = parseSupportMode(JSON.parse(sessionStorage.getItem(KEY) ?? "null"));
    if (mode && window.location.pathname.split("/")[1] === mode.slug) return mode;
  } catch {
    // Not ours or damaged: treated as no session.
  }
  clearSupportMode();
  return null;
}

/** Fixed for the life of the page: the Supabase client is built from it. */
export const supportMode = read();

/** Pages of the person or the owner, which a session never opens. */
export const CLOSED_IN_SUPPORT: ReadonlySet<string> = new Set([
  "sohbet",
  "destek",
  "profil",
  "abonelik",
  "veri-kopyasi",
  "destek-erisimi",
]);

/** "/firma/personel/<id>" → what support_page_view records: a page key and a record id, never a name. */
export function pageOf(pathname: string): { page: string; record: string | null } {
  const [, , page, record] = pathname.split("/");
  return {
    page: page || "genel-bakis",
    record: record && /^[0-9a-f-]{36}$/.test(record) ? record : null,
  };
}
