import { Hono } from "hono";
import type { SendMail } from "../mail";
import type { SendSms } from "../sms";
import { sameSecret } from "./cron";

export interface OutboxRow {
  id: string;
  channel: "email" | "sms";
  template: string;
  attempts: number;
  toEmail: string | null;
  toPhone: string | null;
  toName: string | null;
  tenantSlug: string;
  flowName: string | null;
  subjectName: string | null;
}

export interface OutboxBackend {
  /** Due rows, leased for ten minutes (claim_outbox). */
  claim(limit: number): Promise<OutboxRow[]>;
  /** error undefined = sent; final = never retry. The error is a short code, never personal data. */
  finish(id: string, error?: string, final?: boolean): Promise<void>;
  /** One-time approval-page token for an approval mail; null when no approval is pending (mail then links the panel). */
  link(id: string): Promise<string | null>;
}

/** Page each flow message opens in the panel. */
const PAGES: Record<string, string> = {
  approval_requested: "onaylar",
  approval_reminder: "onaylar",
  flow_failed: "",
};

const SMS_TEXT: Record<string, (r: OutboxRow, url: string) => string> = {
  approval_requested: (r, url) =>
    `Motivera: ${r.subjectName ?? "Bir çalışan"} için "${r.flowName ?? "talep"}" onayınızı bekliyor. ${url}`,
  approval_reminder: (r, url) =>
    `Motivera: "${r.flowName ?? "talep"}" için yanıt süresi doluyor. ${url}`,
};

export type Delivery = { ok: true } | { ok: false; error: string; final: boolean };

export async function deliver(
  row: OutboxRow,
  deps: {
    sendMail: SendMail | null;
    sendSms: SendSms | null;
    panelUrl: string;
    apiUrl?: string;
    link?: (id: string) => Promise<string | null>;
  },
): Promise<Delivery> {
  const page = PAGES[row.template];
  if (page === undefined) return { ok: false, error: "unknown_template", final: true };
  let url = `${deps.panelUrl}/${row.tenantSlug}/${page}`;
  try {
    if (row.channel === "email") {
      if (!row.toEmail) return { ok: false, error: "no_address", final: true };
      if (!deps.sendMail) return { ok: false, error: "mail_off", final: false };
      if (deps.link && deps.apiUrl && row.template.startsWith("approval_")) {
        const token = await deps.link(row.id);
        if (token) url = `${deps.apiUrl}/v1/approval/${token}`;
      }
      await deps.sendMail(row.toEmail, row.template as "approval_requested", {
        recipientName: row.toName ?? "",
        flowName: row.flowName ?? "Talep",
        subjectName: row.subjectName ?? "",
        actionUrl: url,
      });
    } else {
      if (!row.toPhone) return { ok: false, error: "no_number", final: true };
      const text = SMS_TEXT[row.template]?.(row, url);
      if (!text) return { ok: false, error: "no_sms_text", final: true };
      if (!deps.sendSms) return { ok: false, error: "sms_off", final: false };
      await deps.sendSms(row.toPhone, text);
    }
    return { ok: true };
  } catch (err) {
    // Provider errors carry a status code only (never the address or the text).
    return { ok: false, error: (err as Error).message.slice(0, 100), final: false };
  }
}

/** POST /v1/cron/outbox: called every minute by a Hostinger cron job (bearer: CRON_SECRET). */
export function outboxRoutes(
  secret: string | undefined,
  backend: OutboxBackend | null,
  sendMail: SendMail | null,
  sendSms: SendSms | null,
  panelUrl: string,
  apiUrl: string,
) {
  const app = new Hono();
  app.post("/outbox", async (c) => {
    if (!secret || !backend) return c.json({ error: "unavailable" }, 503);
    if (!sameSecret(c.req.header("authorization")?.replace(/^Bearer /, ""), secret))
      return c.json({ error: "unauthorized" }, 401);
    let sent = 0;
    let failed = 0;
    for (const row of await backend.claim(25)) {
      const d = await deliver(row, { sendMail, sendSms, panelUrl, apiUrl, link: backend.link });
      if (d.ok) {
        sent++;
        await backend.finish(row.id);
      } else {
        failed++;
        console.error("cron outbox: send failed", row.template, row.channel, d.error);
        await backend.finish(row.id, d.error, d.final);
      }
    }
    return c.json({ sent, failed });
  });
  return app;
}
