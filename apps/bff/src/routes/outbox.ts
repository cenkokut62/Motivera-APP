import { AUTOMATION_EVENTS, type AutomationEvent, firmMailHtml } from "@motivera/shared";
import { Hono } from "hono";
import type { MailLogo, SendMail } from "../mail";
import { PUSH_BATCH, type PushMessage, type SendPush, pushText, sendAll } from "../push";
import type { SendSms } from "../sms";
import { type HookBackend, runHooks } from "../hooks";
import { sameSecret } from "./cron";
import { translatedValue } from "../mail-texts";
import { approvalSms, reminderSms } from "../sms-texts";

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
  /** The reader's chosen language; absent = Turkish. */
  locale?: string;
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
  /** firm_message: what HQ wrote, already filled in. html: the design, with its slots still open. */
  message?: { subject: string; body: string; html?: string; name?: string; firm?: string };
}

export interface OutboxBackend extends HookBackend {
  /** Due rows, leased for ten minutes (claim_outbox). */
  claim(limit: number): Promise<OutboxRow[]>;
  /** error undefined = sent; final = never retry. The error is a short code, never personal data. */
  finish(id: string, error?: string, final?: boolean): Promise<void>;
  /** One-time approval-page token for an approval mail; null when no approval is pending (mail then links the panel). */
  link(id: string): Promise<string | null>;
  /** Due pushes (claim_push), leased like claim. */
  claimPush(limit: number): Promise<PushRow[]>;
  /** Marks a batch of pushes as sent (finish_pushes). */
  finishPushes(ids: string[]): Promise<void>;
  /** The firm's logo for its people's mails; null when it has none. */
  logo(tenantSlug: string): Promise<MailLogo | null>;
  /** Whether the database made this call (push_key_ok). */
  pushKeyOk(key: string): Promise<boolean>;
  /** Tells HQ "Sistem izleme" that a run finished (worker_ran). */
  ran(result: object): Promise<void>;
  /** The push service said the device token is dead. */
  dropToken(token: string): Promise<void>;
}

export interface PushRow {
  id: string;
  kind: string;
  decision?: string;
  own?: boolean;
  announcementId?: string;
  policyId?: string;
  celebration?: string;
  taskId?: string;
  /** The reader's language; empty is Turkish. */
  locale?: string;
  tokens: string[];
  tenantId?: string;
  tenantSlug: string;
  runId: string | null;
  flowName: string | null;
}

/** Sends push rows to all devices of their people, batched; dead tokens are dropped. One answer per row, in order. */
export async function deliverPushes(
  rows: PushRow[],
  deps: { sendPush: SendPush | null; dropToken: (t: string) => Promise<void> },
): Promise<Delivery[]> {
  const messages: PushMessage[] = [];
  const plan = rows.map((row): Delivery | { from: number; to: number } => {
    const text = pushText(
      row.kind,
      row.flowName ?? "Talep",
      { decision: row.decision, own: row.own },
      row.locale,
    );
    if (!text) return { ok: false, error: "unknown_kind", final: true };
    if (row.tokens.length === 0) return { ok: true };
    if (!deps.sendPush) return { ok: false, error: "push_off", final: false };
    const from = messages.length;
    for (const to of row.tokens)
      messages.push({
        to,
        title: text[0],
        body: text[1],
        data: {
          kind: row.kind,
          runId: row.runId,
          // the address can change, the id cannot; "tenant" stays for older app versions
          tenantId: row.tenantId,
          tenant: row.tenantSlug,
          // announcement, policy: opens that one; celebration: birthday | hire | anniversary;
          // checklist_comment: opens that task
          ...(row.announcementId ? { announcementId: row.announcementId } : {}),
          ...(row.policyId ? { policyId: row.policyId } : {}),
          ...(row.celebration ? { celebration: row.celebration } : {}),
          ...(row.taskId ? { taskId: row.taskId } : {}),
        },
      });
    return { from, to: messages.length };
  });
  const results = deps.sendPush ? await sendAll(deps.sendPush, messages) : [];
  for (const [i, r] of results.entries())
    // A token left behind is only tried again next time.
    if (r === "dead") await deps.dropToken(messages[i]!.to).catch(() => undefined);
  return plan.map((p) => {
    if ("ok" in p) return p;
    const bad = results.slice(p.from, p.to).find((r) => r !== "ok" && r !== "dead");
    return bad ? { ok: false, error: bad.slice(0, 100), final: false } : { ok: true };
  });
}

/** How long one run keeps emptying the push queue; the next call or the cron goes on. */
const DRAIN_MS = 45_000;

/**
 * Empties the push queue. One run at a time in this process: a call during a run makes it look once more, so a row
 * written after the last claim does not wait for the cron. claim_push keeps other processes off the same rows.
 */
export function pushDrain(backend: OutboxBackend, sendPush: SendPush | null) {
  let running: Promise<{ sent: number; failed: number }> | null = null;
  let again = false;
  const run = async () => {
    const total = { sent: 0, failed: 0 };
    const until = Date.now() + DRAIN_MS;
    try {
      let more: boolean;
      do {
        again = false;
        const rows = await backend.claimPush(PUSH_BATCH);
        const done = await deliverPushes(rows, { sendPush, dropToken: backend.dropToken });
        const sent = rows.filter((_, i) => done[i]!.ok).map((r) => r.id);
        if (sent.length) await backend.finishPushes(sent);
        for (const [i, d] of done.entries()) {
          if (d.ok) continue;
          console.error("push failed", rows[i]!.kind, d.error);
          await backend.finish(rows[i]!.id, d.error, d.final);
        }
        total.sent += sent.length;
        total.failed += rows.length - sent.length;
        more = rows.length === PUSH_BATCH;
      } while ((more || again) && Date.now() < until);
      return total;
    } finally {
      running = null;
    }
  };
  return () => {
    if (running) again = true;
    else running = run();
    return running!;
  };
}

/** Page each flow message opens in the panel. */
const PAGES: Record<string, string> = {
  approval_requested: "onaylar",
  approval_reminder: "onaylar",
  chat_unread: "sohbet",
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

/** A name the database did not give, in the reader's language. */
const named = (value: string | null, tr: string, key: string, standIn: string, lang?: string) =>
  value ?? (lang && lang !== "tr" ? translatedValue(key, standIn, lang) : tr);

const SMS_TEXT: Record<string, (r: OutboxRow, url: string) => string> = {
  approval_requested: (r, url) =>
    approvalSms(
      r.locale,
      named(r.subjectName, "Bir çalışan", "subjectName", "Bir çalışan", r.locale),
      named(r.flowName, "talep", "flowName", "Talep", r.locale),
      url,
    ),
  approval_reminder: (r, url) =>
    reminderSms(r.locale, named(r.flowName, "talep", "flowName", "Talep", r.locale), url),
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
    logo?: (tenantSlug: string) => Promise<MailLogo | null>;
  },
): Promise<Delivery> {
  // The card's address is not always the account's, so the language goes along instead of a lookup.
  const { sendMail } = deps;
  if (sendMail && row.locale)
    deps = {
      ...deps,
      sendMail: (to, key, vars, options) =>
        sendMail(to, key, vars, { ...options, lang: row.locale }),
    };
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
        const { subject, body, html, name = "", firm = "" } = row.message;
        const vars = { subject, body, panelUrl: url };
        await deps.sendMail(
          row.toEmail,
          "firm_message",
          vars,
          html ? { html: firmMailHtml(html, { ...vars, name, firm }) } : {},
        );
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
        if (token)
          url = `${deps.apiUrl}/v1/approval/${token}${row.locale && row.locale !== "tr" ? `?lang=${row.locale}` : ""}`;
      }
      // A missing logo never holds a mail back.
      const logo = (await deps.logo?.(row.tenantSlug).catch(() => null)) ?? undefined;
      const vars = {
        recipientName: row.toName ?? "",
        flowName: row.flowName ?? "Talep",
        subjectName: row.subjectName ?? "",
        actionUrl: url,
      };
      const template = row.template as "approval_requested";
      if (logo) await deps.sendMail(row.toEmail, template, vars, { logo });
      else await deps.sendMail(row.toEmail, template, vars);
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

/**
 * POST /v1/cron/outbox: called every minute by a Hostinger cron job (bearer: CRON_SECRET).
 * POST /v1/cron/push: called by the database as soon as a push is queued (bearer: its own key, in Vault).
 */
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
  const drain = backend && pushDrain(backend, sendPush);
  app.post("/push", async (c) => {
    if (!backend || !drain) return c.json({ error: "unavailable" }, 503);
    const key = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!/^[0-9a-f]{64}$/.test(key) || !(await backend.pushKeyOk(key)))
      return c.json({ error: "unauthorized" }, 401);
    // Answered at once: the database does not wait for the sending.
    drain().catch((err: Error) => console.error("push run failed", err.message));
    return c.json({ ok: true }, 202);
  });
  app.post("/outbox", async (c) => {
    if (!secret || !backend) return c.json({ error: "unavailable" }, 503);
    if (!sameSecret(c.req.header("authorization")?.replace(/^Bearer /, ""), secret))
      return c.json({ error: "unauthorized" }, 401);
    // The fallback for pushes the database could not announce. Beside the mails, so neither waits for the other.
    const pushes = drain!();
    pushes.catch(() => undefined); // awaited below
    const hooks = runHooks(backend);
    hooks.catch(() => undefined); // awaited below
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
        logo: backend.logo,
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
    for (const p of [
      await pushes,
      // Its own failure must not hide the mails' result.
      await hooks.catch(() => ({ sent: 0, failed: 1 })),
    ]) {
      sent += p.sent;
      failed += p.failed;
    }
    // Monitoring only. Silent: a lost report already shows in HQ as a late job.
    await backend.ran({ sent, failed }).catch(() => undefined);
    return c.json({ sent, failed });
  });
  return app;
}
