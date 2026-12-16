// Provider-agnostic SMS sending (decision doc §2.5): callers only see sendSms(); the provider sits behind it.
// Resolves to the provider's order id, which its delivery reports name.
export type SendSms = (to: string, text: string) => Promise<string | undefined>;

export interface SmsEnv {
  SMS_PROVIDER?: string;
  ILETIMERKEZI_API_KEY?: string;
  ILETIMERKEZI_API_HASH?: string;
  ILETIMERKEZI_SENDER?: string;
}

const ILETIMERKEZI_URL = "https://api.iletimerkezi.com/v1/send-sms/json";
// Supabase gives its Send SMS hook about 5 s; a slower provider answer is a failed send anyway.
const TIMEOUT_MS = 5000;

/**
 * İleti Merkezi (decision 2026-12-16). Key and hash are both static values from its panel.
 * Only transactional texts are sent (codes, account notices), so İYS is not checked (iys=0).
 * Errors carry the provider's status code only, never the number or the text.
 */
export function iletiMerkeziSender(
  key: string,
  hash: string,
  sender: string,
  fetchImpl: typeof fetch = fetch,
): SendSms {
  return async (to, text) => {
    const res = await fetchImpl(ILETIMERKEZI_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        request: {
          authentication: { key, hash },
          order: {
            sender,
            iys: "0",
            message: { text, receipents: { number: [to.replace(/^\+/, "")] } },
          },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as {
      response?: { status?: { code?: string | number }; order?: { id?: string | number } };
    } | null;
    // The code comes as a string or a number depending on the endpoint; the HTTP status mirrors it.
    const code = String(body?.response?.status?.code ?? res.status);
    if (!res.ok || code !== "200") throw new Error(`iletimerkezi ${code}`);
    const id = body?.response?.order?.id;
    return id == null ? undefined : String(id);
  };
}

/** Returns null while SMS is off (SMS_PROVIDER empty or "none") or the provider lacks credentials. */
export function createSmsSender(env: SmsEnv): SendSms | null {
  switch (env.SMS_PROVIDER ?? "") {
    case "":
    case "none":
      return null;
    case "iletimerkezi": {
      const { ILETIMERKEZI_API_KEY: key, ILETIMERKEZI_API_HASH: hash } = env;
      const sender = env.ILETIMERKEZI_SENDER;
      if (!key || !hash || !sender) {
        console.warn("İleti Merkezi credentials or sender missing: SMS is off");
        return null;
      }
      return iletiMerkeziSender(key, hash, sender);
    }
    default:
      throw new Error(`Unknown SMS_PROVIDER: ${env.SMS_PROVIDER}`);
  }
}
