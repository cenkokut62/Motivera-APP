import { Hono } from "hono";
import type { SendSms } from "../sms";

/** True when the bearer is an HQ session (2FA) holding the permission. */
export type HqPermissionCheck = (accessToken: string, key: string) => Promise<boolean>;

const PHONE = /^\+[1-9]\d{7,14}$/;
export const TEST_SMS_TEXT =
  "Motivera SMS denemesi: bu mesaj HQ panelinden gönderildi. Yanıt vermenize gerek yok.";

/**
 * POST /v1/hq/sms/test (bearer: HQ session with hq.mobile.manage): one fixed text to the given
 * number, to check the provider, sender name and balance. 5 per HQ user an hour; the number
 * never reaches the logs.
 */
export function hqSmsRoutes(
  can: HqPermissionCheck | null,
  sendSms: SendSms | null,
  now: () => number = Date.now,
) {
  const app = new Hono();
  const sent = new Map<string, number[]>();

  app.post("/sms/test", async (c) => {
    if (!can) return c.json({ error: "unavailable" }, 503);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    if (!(await can(token, "hq.mobile.manage"))) return c.json({ error: "forbidden" }, 403);
    if (!sendSms) return c.json({ error: "sms_off" }, 503);
    const body = (await c.req.json().catch(() => null)) as { phone?: unknown } | null;
    const phone = typeof body?.phone === "string" ? body.phone : "";
    if (!PHONE.test(phone)) return c.json({ error: "validation" }, 400);

    // Keyed by token tail: one HQ session, one bucket. shortcut: per-process, fine for one BFF instance.
    const key = token.slice(-32);
    const recent = (sent.get(key) ?? []).filter((t) => now() - t < 60 * 60 * 1000);
    if (recent.length >= 5) return c.json({ error: "rate_limited" }, 429);
    sent.set(key, [...recent, now()]);

    try {
      const orderId = await sendSms(phone, TEST_SMS_TEXT);
      return c.json({ ok: true, orderId: orderId ?? null });
    } catch (err) {
      const message = (err as Error).message;
      console.error("hq_test_sms_failed", message);
      // The provider's status code helps HQ: 401 key/hash, 451 sender name, 452 balance, …
      return c.json({ error: "send_failed", provider: message.replace(/^iletimerkezi /, "") }, 502);
    }
  });

  return app;
}
