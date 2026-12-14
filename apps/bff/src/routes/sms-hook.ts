import { normalizeTrMobile } from "@motivera/shared";
import { Hono } from "hono";
import { createRateLimiter } from "../rate-limit";
import type { SendSms } from "../sms";
import { verifyWebhook } from "../webhook-signature";

// Supabase Auth "Send SMS" hook (https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook).
// Errors use the hook's { error: { http_code, message } } shape. Phone numbers and codes are never logged.
const hookError = (http_code: number, message: string) => ({ error: { http_code, message } });

export function smsHookRoutes(
  secret: string | undefined,
  sendSms: SendSms | null,
  now?: () => number,
) {
  const app = new Hono();
  const perNumber = createRateLimiter(3, 60 * 60 * 1000, now); // doc §16: 3 codes per number per hour

  app.post("/", async (c) => {
    if (!secret) return c.json(hookError(503, "Hook is not configured"), 503);
    const body = await c.req.text();
    const ok = verifyWebhook(
      secret,
      {
        id: c.req.header("webhook-id"),
        timestamp: c.req.header("webhook-timestamp"),
        signature: c.req.header("webhook-signature"),
      },
      body,
    );
    if (!ok) return c.json(hookError(401, "Invalid signature"), 401);

    const payload = JSON.parse(body) as { user?: { phone?: string }; sms?: { otp?: string } };
    const phone = normalizeTrMobile(payload.user?.phone ?? "");
    const otp = payload.sms?.otp;
    if (!phone || !otp)
      return c.json(hookError(400, "Yalnızca Türkiye cep telefonlarına SMS gönderilir."), 400);
    if (!perNumber(phone))
      return c.json(hookError(429, "Çok fazla kod istendi, bir saat sonra tekrar deneyin."), 429);
    if (!sendSms) return c.json(hookError(503, "SMS servisi henüz etkin değil."), 503);

    try {
      await sendSms(phone, `Motivera doğrulama kodunuz: ${otp}. Kodu kimseyle paylaşmayın.`);
    } catch {
      console.error("sms-hook: provider send failed");
      return c.json(hookError(502, "SMS gönderilemedi, tekrar deneyin."), 502);
    }
    return c.json({}, 200);
  });

  return app;
}
