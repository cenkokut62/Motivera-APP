import { Hono } from "hono";
import { verifyWebhook } from "../webhook-signature";

// Supabase Auth "Send SMS" hook (https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook).
// Decision 2026-12-17: no product flow sends SMS through Supabase Auth. Accounts get their phone from
// the BFF (admin, confirmed) and every code goes out from the BFF (sendSms). Anyone holding the
// publishable key could otherwise call signUp({ phone }) or signInWithOtp({ phone }) and make us pay
// for SMS, so the hook refuses every request; a refused signup rolls back and opens no account.
// Errors use the hook's { error: { http_code, message } } shape.
const hookError = (http_code: number, message: string) => ({ error: { http_code, message } });

export function smsHookRoutes(secret: string | undefined) {
  const app = new Hono();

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
    console.info("sms_hook_refused");
    return c.json(hookError(403, "Bu işlem SMS ile yapılamaz."), 403);
  });

  return app;
}
