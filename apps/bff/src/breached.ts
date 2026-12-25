/**
 * Has this password appeared in a known leak? (Have I Been Pwned, k-anonymity: only the first five
 * characters of its SHA-1 leave here.) An unreachable service answers no: it must not stop a sign-up.
 */
export async function breachedPassword(
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const sha1 = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hex = [...new Uint8Array(sha1)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const rest = hex.slice(5).toUpperCase();
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`, {
      headers: { "add-padding": "true" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    // "SUFFIX:COUNT" lines; padding rows have a count of 0.
    return (await res.text())
      .split("\n")
      .some((line) => line.startsWith(rest) && !/:0\s*$/.test(line));
  } catch {
    return false;
  }
}

export const BREACHED_MESSAGE =
  "Bu şifre daha önce sızdırılmış şifre listelerinde geçiyor, başka bir şifre seçin";
