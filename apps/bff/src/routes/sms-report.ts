import { Hono } from "hono";
import type { AccountsBackend } from "./accounts";
import { sameSecret } from "./cron";

/**
 * POST /v1/hooks/iletimerkezi/:token — İleti Merkezi delivery reports (panel: Ayarlar → API → Webhook).
 * The provider does not sign them, so the URL carries a secret (ILETIMERKEZI_WEBHOOK_TOKEN).
 * Body: {"report": {"id", "packet_id", "status": "accepted"|"delivered"|"undelivered", "to", "body"}}.
 * "to" and "body" (the code) are read by nobody and never logged.
 */
export function smsReportRoutes(token: string | undefined, backend: AccountsBackend | null) {
  const app = new Hono();

  app.post("/:token", async (c) => {
    if (!token || !backend) return c.json({ error: "not_configured" }, 503);
    if (!sameSecret(c.req.param("token"), token)) return c.json({ error: "forbidden" }, 403);
    const body = (await c.req.json().catch(() => null)) as {
      report?: { packet_id?: string | number; status?: string };
    } | null;
    const orderId = body?.report?.packet_id;
    const status = body?.report?.status;
    if (orderId == null || typeof status !== "string") return c.json({ error: "invalid" }, 400);
    try {
      await backend.recordSmsDelivery(String(orderId), status);
    } catch (err) {
      // 500 lets the provider retry, if it does; the database keeps no partial state.
      console.error("sms_report_failed", (err as Error).message);
      return c.json({ error: "failed" }, 500);
    }
    return c.json({ ok: true });
  });

  return app;
}
