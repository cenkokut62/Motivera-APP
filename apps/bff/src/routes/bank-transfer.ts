import {
  bankAccountSchema,
  refundSentSchema,
  tenantSlugSchema,
  transferApproveSchema,
  transferInvoiceSchema,
  transferNoticeSchema,
  transferRejectSchema,
} from "@motivera/shared";
import { type Context, Hono } from "hono";
import type { SendMail } from "../mail";

/** What the database says about a notice, for the mails. */
export interface NoticeMail {
  id: string;
  tenant: string;
  slug: string;
  code: string;
  amount: number;
  email: string | null;
  invoice_email?: string | null;
  invoice_no?: string | null;
  invoice_path?: string | null;
  reason?: string | null;
  until?: string | null;
}

export interface BankTransferBackend {
  /** A database function as the caller, so that the database decides who may; code is the Postgres error code. */
  rpc(
    accessToken: string,
    fn: string,
    args: Record<string, unknown>,
  ): Promise<{ data: unknown } | { code: string; message: string }>;
  /** E-mail addresses of the HQ people who hold the key. */
  hqEmails(key: "hq.billing.manage" | "hq.bank.manage" | "hq.bank.approve"): Promise<string[]>;
  /** The caller's own address. */
  email(accessToken: string): Promise<string | null>;
  /** A file from billing-files as base64; null when it cannot be read. */
  file(path: string): Promise<string | null>;
}

const STATUS = { "42501": 403, "55000": 409, "23505": 409, "22023": 400, P0002: 404 } as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const tl = (kurus: number) =>
  `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2 }).format(kurus / 100)} TL`;
const dayText = (day: string) =>
  new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(day));

/**
 * Paying by bank transfer (doc §15). The database checks who may; these routes add the mails.
 * POST /v1/tenants/:slug/billing/transfer-notice   the owner reports a payment
 * POST /v1/hq/transfers/:id/approve|reject|invoice  HQ decides and sends the invoice
 * POST /v1/hq/refunds/:id/sent                       HQ marks a refund sent
 * POST /v1/hq/bank-accounts                          HQ adds or changes an account
 * POST /v1/hq/bank-accounts/changes/:id/approve      a second person approves a new IBAN
 */
export function bankTransferRoutes(
  backend: BankTransferBackend | null,
  sendMail: SendMail | null,
  panelUrl: string,
  hqUrl: string,
) {
  const app = new Hono();

  const bearer = (c: Context) => c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];

  /** A mail that fails never undoes what the database did; false tells the caller. */
  async function mail(what: string, send: (to: SendMail) => Promise<unknown>) {
    if (!sendMail) return false;
    try {
      await send(sendMail);
      return true;
    } catch (err) {
      console.error(`bank transfer: ${what} mail failed`, (err as Error).message);
      return false;
    }
  }

  async function call(c: Context, fn: string, args: Record<string, unknown>) {
    const token = bearer(c);
    if (!backend || !token) return { response: c.json({ error: "forbidden" }, 403) };
    const res = await backend.rpc(token, fn, args);
    if ("code" in res) {
      const status = STATUS[res.code as keyof typeof STATUS];
      if (!status) {
        console.error(`bank transfer: ${fn} failed`, res.code);
        return { response: c.json({ error: "server" }, 500) };
      }
      // The function's own short word (card, waiting, invoice, ...), never data.
      return { response: c.json({ error: res.message }, status) };
    }
    return { data: res.data, token, backend };
  }

  const panelLink = (n: NoticeMail) => `${panelUrl}/${n.slug}/abonelik`;

  app.post("/tenants/:slug/billing/transfer-notice", async (c) => {
    const slug = tenantSlugSchema.safeParse(c.req.param("slug"));
    const body = transferNoticeSchema.safeParse(await c.req.json().catch(() => null));
    if (!slug.success || !body.success) return c.json({ error: "validation" }, 400);
    const v = body.data;
    const res = await call(c, "submit_transfer_notice", {
      p_order_id: v.orderId,
      p_amount: v.amount,
      p_sender: v.sender,
      p_bank: v.sendingBank,
      p_paid_on: v.paidOn,
      p_paid_time: v.paidTime,
      p_receipt_path: v.receiptPath,
      p_code_written: v.codeWritten,
      p_note: v.note,
    });
    if ("response" in res) return res.response;
    const n = res.data as NoticeMail;
    const vars = { tenantName: n.tenant, code: n.code, amount: tl(n.amount) };
    if (n.email)
      await mail("received", (send) =>
        send(
          n.email!,
          "transfer_received",
          { ...vars, billingUrl: panelLink(n) },
          { idempotencyKey: `transfer-received-${n.id}` },
        ),
      );
    for (const [i, to] of (await res.backend.hqEmails("hq.billing.manage")).entries())
      await mail("new notice", (send) =>
        send(
          to,
          "transfer_new_hq",
          { ...vars, hqUrl: `${hqUrl}/odemeler` },
          { idempotencyKey: `transfer-new-${n.id}-${i}` },
        ),
      );
    return c.json({ id: n.id }, 201);
  });

  app.post("/hq/refunds/:id/sent", async (c) => {
    const id = c.req.param("id");
    const body = refundSentSchema.safeParse(await c.req.json().catch(() => null));
    if (!UUID.test(id) || !body.success) return c.json({ error: "validation" }, 400);
    const res = await call(c, "hq_refund_sent", { p_id: id, p_sent_on: body.data.sentOn });
    if ("response" in res) return res.response;
    const n = res.data as {
      id: string;
      tenant: string;
      slug: string;
      amount: number;
      sent_on: string;
      email: string | null;
    };
    const mailed =
      !!n.email &&
      (await mail("refund", (send) =>
        send(
          n.email!,
          "refund_sent",
          {
            tenantName: n.tenant,
            amount: tl(n.amount),
            sentDate: dayText(n.sent_on),
            billingUrl: `${panelUrl}/${n.slug}/abonelik`,
          },
          { idempotencyKey: `refund-sent-${n.id}` },
        ),
      ));
    return c.json({ mailed });
  });

  app.post("/hq/transfers/:id/approve", async (c) => {
    const id = c.req.param("id");
    const body = transferApproveSchema.safeParse(await c.req.json().catch(() => null));
    if (!UUID.test(id) || !body.success) return c.json({ error: "validation" }, 400);
    const res = await call(c, "hq_approve_transfer", { p_notice_id: id, p_from: body.data.from });
    if ("response" in res) return res.response;
    const n = res.data as NoticeMail;
    const mailed =
      !!n.email &&
      (await mail("approved", (send) =>
        send(
          n.email!,
          "transfer_approved",
          {
            tenantName: n.tenant,
            code: n.code,
            untilDate: dayText(n.until!),
            billingUrl: panelLink(n),
          },
          { idempotencyKey: `transfer-approved-${n.id}` },
        ),
      ));
    return c.json({ mailed });
  });

  app.post("/hq/transfers/:id/reject", async (c) => {
    const id = c.req.param("id");
    const body = transferRejectSchema.safeParse(await c.req.json().catch(() => null));
    if (!UUID.test(id) || !body.success) return c.json({ error: "validation" }, 400);
    const res = await call(c, "hq_reject_transfer", {
      p_notice_id: id,
      p_reason: body.data.reason,
    });
    if ("response" in res) return res.response;
    const n = res.data as NoticeMail;
    const mailed =
      !!n.email &&
      (await mail("rejected", (send) =>
        send(
          n.email!,
          "transfer_rejected",
          { tenantName: n.tenant, code: n.code, reason: n.reason!, billingUrl: panelLink(n) },
          { idempotencyKey: `transfer-rejected-${n.id}` },
        ),
      ));
    return c.json({ mailed });
  });

  app.post("/hq/transfers/:id/invoice", async (c) => {
    const id = c.req.param("id");
    const body = transferInvoiceSchema.safeParse(await c.req.json().catch(() => null));
    if (!UUID.test(id) || !body.success) return c.json({ error: "validation" }, 400);
    const res = await call(c, "hq_transfer_invoice", {
      p_notice_id: id,
      p_number: body.data.number,
      p_path: body.data.path,
    });
    if ("response" in res) return res.response;
    const n = res.data as NoticeMail;
    // The database checked that the path is this firm's invoice.
    const pdf = await res.backend.file(n.invoice_path!);
    const mailed =
      !!pdf &&
      !!n.invoice_email &&
      (await mail("invoice", (send) =>
        send(
          n.invoice_email!,
          "transfer_invoice",
          { tenantName: n.tenant, invoiceNo: n.invoice_no!, billingUrl: panelLink(n) },
          {
            attachments: [{ filename: "motivera-fatura.pdf", content: pdf }],
            // A replaced file goes out again.
            idempotencyKey: `transfer-invoice-${n.invoice_path}`,
          },
        ),
      ));
    if (mailed) await res.backend.rpc(res.token, "hq_transfer_invoice_sent", { p_notice_id: id });
    return c.json({ mailed });
  });

  app.post("/hq/bank-accounts", async (c) => {
    const body = bankAccountSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation" }, 400);
    const v = body.data;
    const res = await call(c, "hq_save_bank_account", {
      p_id: v.id,
      p_iban: v.iban,
      p_bank_name: v.bankName,
      p_branch: v.branch,
      p_holder: v.holder,
      p_active: v.active,
    });
    if ("response" in res) return res.response;
    // True: a new or different IBAN waits, and those who can approve it hear of it.
    if (res.data === true) {
      const changedBy = (await res.backend.email(res.token)) ?? "HQ";
      for (const to of await res.backend.hqEmails("hq.bank.approve"))
        await mail("bank account request", (send) =>
          send(to, "bank_account_pending", {
            bankName: v.bankName,
            ibanEnd: v.iban.slice(-4),
            changedBy,
            hqUrl: `${hqUrl}/odemeler`,
          }),
        );
    }
    return c.json({ ok: true, pending: res.data === true });
  });

  app.post("/hq/bank-accounts/changes/:id/approve", async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return c.json({ error: "validation" }, 400);
    const res = await call(c, "hq_approve_bank_change", { p_id: id });
    if ("response" in res) return res.response;
    const done = res.data as { bank_name: string; iban_end: string; requested_by: string | null };
    // Now the money goes elsewhere: the whole bank team hears of it.
    for (const to of await res.backend.hqEmails("hq.bank.manage"))
      await mail("bank account", (send) =>
        send(to, "bank_account_changed", {
          bankName: done.bank_name,
          ibanEnd: done.iban_end,
          changedBy: done.requested_by ?? "HQ",
          hqUrl: `${hqUrl}/odemeler`,
        }),
      );
    return c.json({ ok: true });
  });

  return app;
}
