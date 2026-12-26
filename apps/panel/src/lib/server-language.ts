import { serverText } from "@motivera/shared";

/**
 * The database speaks Turkish. A refused request gets its message in the reader's language before
 * anything shows it; `hint` keeps the original for code that looks for one.
 */
export function translatingFetch(lang: string, send: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const res = await send(input, init);
    if (lang === "tr" || res.ok) return res;
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as { message?: unknown } | null;
    if (typeof body?.message !== "string") return res;
    const message = serverText(body.message, lang);
    if (message === body.message) return res;
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    return new Response(JSON.stringify({ ...body, message, hint: body.message }), {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  };
}
