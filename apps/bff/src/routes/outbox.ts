import { AUTOMATION_EVENTS, type AutomationEvent } from "@motivera/shared";
import { Hono } from "hono";
import type { SendMail } from "../mail";
import { type SendPush, pushText } from "../push";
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
  /** report_ready: the saved report to open. */
  report?: { id: string; name: string };
  /** support_*: the ticket to open. */
  ticket?: { id: string; number: number; tenantName: string };
  /** owner_*, tenant_assigned, automation_alert: the firm it is about. */
  tenantName?: string;
  /** tenant_assigned, automation_alert: the firm to open in HQ. */
  firmId?: string;
  /** automation_alert: the rule that worked. */
  rule?: { name: string; event: string; threshold: number | null };
  /** firm_message: what HQ wrote, already filled in. */
  message?: { subject: string; body: string };
}

export interface OutboxBackend {
  /** Due rows, leased for ten minutes (claim_outbox). */
  claim(limit: number): Promise<OutboxRow[]>;
  /** error undefined = sent; final = never retry. The error is a short code, never personal data. */
  finish(id: string, error?: string, final?: boolean): Promise<void>;
  /** One-time approval-page token for an approval mail; null when no approval is pending (mail then links the panel). */
  link(id: string): Promise<string | null>;
  /** Due pushes (claim_push), leased like claim. */
  claimPush(limit: number): Promise<PushRow[]>;
  /** Tells HQ "Sistem izleme" that a run finished (worker_ran). */
  ran(result: object): Promise<void>;
  /** The push service said the device token is dead. */
  dropToken(token: string): Promise<void>;
}

export interface PushRow {
  id: string;
  kind: string;
  decision?: string;
  announcementId?: string;
  celebration?: string;
  taskId?: string;
  tokens: string[];
  tenantId?: string;
  tenantSlug: string;
  runId: string | null;
  flowName: string | null;
}

/** Sends one push row to all of the person's devices; dead tokens are dropped. */
export async function deliverPush(
  row: PushRow,
  deps: { sendPush: SendPush | null; dropToken: (t: string) => Promise<void> },
): Promise<Delivery> {
  const text = pushText(row.kind, row.flowName ?? "Talep", { decision: row.decision });
  if (!text) return { ok: false, error: "unknown_kind", final: true };
  if (row.tokens.length === 0) return { ok: true };
  if (!deps.sendPush) return { ok: false, error: "push_off", final: false };
  try {
    const results = await deps.sendPush(
      row.tokens.map((to) => ({
        to,
        title: text[0],
        body: text[1],
        data: {
          kind: row.kind,
          runId: row.runId,
          // the address can change, the id cannot; "tenant" stays for older app versions
          tenantId: row.tenantId,
          tenant: row.tenantSlug,
          // announcement: opens that announcement; celebration: birthday | hire | anniversary;
          // checklist_comment: opens that task
          ...(row.announcementId ? { announcementId: row.announcementId } : {}),
          ...(row.celebration ? { celebration: row.celebration } : {}),
          ...(row.taskId ? { taskId: row.taskId } : {}),
        },
      })),
    );
    for (const [i, r] of results.entries()) if (r === "dead") await deps.dropToken(row.tokens[i]!);
    const bad = results.find((r) => r !== "ok" && r !== "dead");
    return bad ? { ok: false, error: bad.slice(0, 100), final: false } : { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message.slice(0, 100), final: false };
  }
}

/** Page each flow message opens in the panel. */
const PAGES: Record<string, string> = {
  approval_requested: "onaylar",
  approval_reminder: "onaylar",
  flow_failed: "",
  report_ready: "raporlar",
  support_assigned: "destek",
  support_message: "destek",
  support_reply: "destek",
  owner_offer: "firma",
  owner_changed: "firma",
  tenant_assigned: "",
  automation_alert: "",
  firm_message: "",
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
    hqUrl?: string;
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
      if (row.template === "report_ready") {
        if (!row.report) return { ok: false, error: "no_report", final: true };
        await deps.sendMail(row.toEmail, "report_ready", {
          recipientName: row.toName ?? "",
          reportName: row.report.name,
          actionUrl: `${url}?kayit=${row.report.id}`,
        });
        return { ok: true };
      }
      if (row.template.startsWith("owner_")) {
        await deps.sendMail(row.toEmail, row.template as "owner_offer", {
          tenantName: row.tenantName ?? "Firmanız",
          actionUrl: url,
        });
        return { ok: true };
      }
      if (row.template === "tenant_assigned") {
        await deps.sendMail(row.toEmail, "tenant_assigned", {
          tenantName: row.tenantName ?? "Firma",
          actionUrl: `${deps.hqUrl}/firmalar/${row.firmId}?bolum=takip`,
        });
        return { ok: true };
      }
      if (row.template === "automation_alert") {
        const event = AUTOMATION_EVENTS[row.rule?.event as AutomationEvent];
        if (!row.rule || !event) return { ok: false, error: "no_rule", final: true };
        await deps.sendMail(row.toEmail, "automation_alert", {
          tenantName: row.tenantName ?? "Firma",
          reason: event.reason(row.rule.threshold ?? 0),
          ruleName: row.rule.name,
          actionUrl: `${deps.hqUrl}/firmalar/${row.firmId}?bolum=takip`,
        });
        return { ok: true };
      }
      if (row.template === "firm_message") {
        if (!row.message) return { ok: false, error: "no_message", final: true };
        await deps.sendMail(row.toEmail, "firm_message", { ...row.message, panelUrl: url });
        return { ok: true };
      }
      if (row.template.startsWith("support_")) {
        if (!row.ticket) return { ok: false, error: "no_ticket", final: true };
        const { id, number, tenantName } = row.ticket;
        const ticketNumber = String(number);
        if (row.template === "support_reply")
          await deps.sendMail(row.toEmail, "support_reply", {
            ticketNumber,
            actionUrl: `${url}/${id}`,
          });
        else
          await deps.sendMail(row.toEmail, row.template as "support_assigned", {
            ticketNumber,
            tenantName,
            actionUrl: `${deps.hqUrl}/destek/${id}`,
          });
        return { ok: true };
      }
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
  hqUrl: string,
  sendPush: SendPush | null = null,
) {
  const app = new Hono();
  app.post("/outbox", async (c) => {
    if (!secret || !backend) return c.json({ error: "unavailable" }, 503);
    if (!sameSecret(c.req.header("authorization")?.replace(/^Bearer /, ""), secret))
      return c.json({ error: "unauthorized" }, 401);
    let sent = 0;
    let failed = 0;
    for (const row of await backend.claim(25)) {
      const d = await deliver(row, {
        sendMail,
        sendSms,
        panelUrl,
        hqUrl,
        apiUrl,
        link: backend.link,
      });
      if (d.ok) {
        sent++;
        await backend.finish(row.id);
      } else {
        failed++;
        console.error("cron outbox: send failed", row.template, row.channel, d.error);
        await backend.finish(row.id, d.error, d.final);
      }
    }
    for (const row of await backend.claimPush(25)) {
      const d = await deliverPush(row, { sendPush, dropToken: backend.dropToken });
      if (d.ok) {
        sent++;
        await backend.finish(row.id);
      } else {
        failed++;
        console.error("cron outbox: push failed", row.kind, d.error);
        await backend.finish(row.id, d.error, d.final);
      }
    }
    // Monitoring only. Silent: a lost report already shows in HQ as a late job.
    await backend.ran({ sent, failed }).catch(() => undefined);
    return c.json({ sent, failed });
  });
  return app;
}
