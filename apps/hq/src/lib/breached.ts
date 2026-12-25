import { BFF_URL } from "./supabase";

/** The message to show when the password is on a leak list; an unreachable check lets it through. */
export async function leakedPassword(password: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${BFF_URL}/v1/auth/password-check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
      signal: AbortSignal.timeout(5000),
    });
    return ((await res.json()) as { message?: string }).message;
  } catch {
    return undefined;
  }
}
