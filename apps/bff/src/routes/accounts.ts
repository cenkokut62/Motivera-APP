import { tenantSlugSchema } from "@motivera/shared";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";
import type { SendSms } from "../sms";
import { newTempCode, tempCodeHash } from "../temp-code";

export interface AccountCaller {
  actorId: string;
  tenantId: string;
  tenantName: string;
}

export interface IssuedCode {
  userId: string;
  email: string | null;
  phone: string | null;
  tenantName: string;
}

export type Notice = "sent" | "no_email" | "send_failed";

export interface AccountsBackend {
  /** Null unless the bearer holds employees.create and members.invite in this tenant (checked as the user). */
  caller(accessToken: string, slug: string): Promise<AccountCaller | null>;
  /** existing only when the e-mail and the phone both belong to that one account (doc §6). */
  resolveAccount(
    email: string | null,
    phone: string,
  ): Promise<{ result: "new" | "existing" | "conflict"; userId: string | null }>;
  /** New account with a random password nobody sees; null when the e-mail or phone was taken meanwhile. */
  createUser(input: {
    email: string | null;
    phone: string;
    fullName: string;
  }): Promise<string | null>;
  deleteUser(userId: string): Promise<void>;
  /** Card, account link and membership in one transaction; the database checks the actor again. */
  createCard(input: {
    actorId: string;
    tenantId: string;
    userId: string;
    newAccount: boolean;
    employee: Record<string, unknown>;
    personal: Record<string, unknown>;
  }): Promise<{ id: string } | { error: { code: string; message: string } }>;
  /** An active card with no account (its owner deleted it); null when not allowed or it has one. */
  cardWithoutAccount(
    actorId: string,
    tenantId: string,
    employeeId: string,
  ): Promise<{ email: string | null; phone: string | null; fullName: string } | null>;
  linkAccount(input: {
    actorId: string;
    tenantId: string;
    employeeId: string;
    userId: string;
    newAccount: boolean;
  }): Promise<"ok" | "taken" | "not_found">;
  /** Stores a new code hash (the old one stops working); null when not allowed or no pending account. */
  issueCode(
    actorId: string,
    tenantId: string,
    employeeId: string,
    codeHash: string,
  ): Promise<IssuedCode | null>;
  markNotified(
    userId: string,
    error: Exclude<Notice, "sent"> | null,
    smsOrderId?: string,
  ): Promise<void>;
  /** İleti Merkezi delivery report for an order (doc §2.5). */
  recordSmsDelivery(orderId: string, status: string): Promise<void>;
  /** "Giriş numarasını güncelle": the account's phone becomes the card's (members.invite). */
  setLoginPhone(
    actorId: string,
    tenantId: string,
    employeeId: string,
  ): Promise<"ok" | "taken" | "not_found">;
  /** Cards of this tenant whose notice has not gone out. */
  unnotified(actorId: string, tenantId: string): Promise<string[]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE = /^\+[1-9]\d{7,14}$/;
const BULK = 25;
const IMPORT = 25;

const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * POST /v1/tenants/:slug/employees: personnel card with its sign-in account (doc §6).
 * POST /v1/tenants/:slug/employees/import: up to 25 cards from the Excel import, no notice yet.
 * POST /v1/tenants/:slug/employees/:employeeId/temp-code: "Yeni geçici kod gönder".
 * POST /v1/tenants/:slug/employees/:employeeId/account: "Hesap aç" on a card without an account.
 * POST /v1/tenants/:slug/employees/:employeeId/login-phone: "Giriş numarasını güncelle".
 * POST /v1/tenants/:slug/account-notices: "Bildirimleri gönder" for cards not yet notified;
 *   optional { ids } narrows it to those people.
 * Bearer: the panel session of the person doing it.
 */
export function accountsRoutes(
  backend: AccountsBackend | null,
  sendMail: SendMail | null,
  sendSms: SendSms | null,
  panelUrl: string,
  tempCodeSecret: string | undefined,
  now?: () => number,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  const app = new Hono();
  const limit = createRateLimiter(120, 60 * 60 * 1000, now);

  async function context(c: {
    req: { header(n: string): string | undefined; param(n: string): string };
  }) {
    if (!limit(clientIp((n) => c.req.header(n)))) return "rate_limited" as const;
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const slug = tenantSlugSchema.safeParse(c.req.param("slug"));
    if (!token || !slug.success) return "forbidden" as const;
    const caller = await backend!.caller(token, slug.data);
    return caller ? { ...caller, slug: slug.data } : ("forbidden" as const);
  }

  /** A new code to the person's e-mail (and phone once an SMS provider exists). Never throws. */
  async function notify(
    ctx: AccountCaller & { slug: string },
    employeeId: string,
  ): Promise<Notice | null> {
    const code = newTempCode();
    const issued = await backend!.issueCode(
      ctx.actorId,
      ctx.tenantId,
      employeeId,
      tempCodeHash(tempCodeSecret!, code),
    );
    if (!issued) return null;
    let sent = false;
    let failed = false;
    let smsOrderId: string | undefined;
    if (issued.email && sendMail) {
      try {
        await sendMail(issued.email, "account_created", {
          tenantName: issued.tenantName,
          code,
          loginUrl: `${panelUrl}/${ctx.slug}`,
        });
        sent = true;
      } catch (err) {
        failed = true;
        console.error("account_notice_failed", (err as Error).message);
      }
    } else if (issued.email) failed = true;
    if (issued.phone && sendSms) {
      try {
        smsOrderId = await sendSms(
          `+${issued.phone.replace(/^\+/, "")}`,
          `${issued.tenantName} firmasında personel hesabınız açıldı. Geçici kodunuz: ${code} (7 gün geçerli). İlk girişte yeni şifre belirlemeniz istenecek.`,
        );
        sent = true;
      } catch (err) {
        failed = true;
        console.error("account_sms_failed", (err as Error).message);
      }
    }
    const notice: Notice = sent ? "sent" : failed ? "send_failed" : "no_email";
    await backend!.markNotified(issued.userId, notice === "sent" ? null : notice, smsOrderId);
    return notice;
  }

  function tellAdded(ctx: AccountCaller & { slug: string }, email: string | null) {
    if (email && sendMail)
      void sendMail(email, "member_added", {
        tenantName: ctx.tenantName,
        loginUrl: `${panelUrl}/${ctx.slug}`,
      }).catch((err: Error) => console.error("member_added_failed", err.message));
  }

  type Caller = AccountCaller & { slug: string };
  type Created =
    | { status: 201; body: { id: string; account: "created" | "linked"; notice?: Notice | null } }
    | { status: 400 | 409; body: { error: string; code?: string; message?: string } };

  /**
   * One card with its account. With notifyNow false (Excel import) the new account gets no code
   * yet: "Bildirimleri gönder" sends it later (unnotified_accounts).
   */
  async function createOne(ctx: Caller, row: unknown, notifyNow: boolean): Promise<Created> {
    if (!isObject(row) || !isObject(row.employee) || !isObject(row.personal))
      return { status: 400, body: { error: "validation" } };
    const { employee, personal } = row;
    const phone = str(personal.mobile_phone);
    if (!phone || !PHONE.test(phone)) return { status: 400, body: { error: "validation" } };
    // The card's account address: work e-mail, else personal e-mail (doc §6).
    const email = (str(employee.work_email) ?? str(personal.personal_email))?.toLowerCase() ?? null;

    const match = await backend!.resolveAccount(email, phone);
    // Same answer for every mismatch: never tells which account holds the e-mail or the phone.
    if (match.result === "conflict") return { status: 409, body: { error: "account_conflict" } };
    const newAccount = match.result === "new";
    const userId = newAccount
      ? await backend!.createUser({
          email,
          phone,
          fullName: [str(employee.first_name), str(employee.last_name)].filter(Boolean).join(" "),
        })
      : match.userId;
    if (!userId) return { status: 409, body: { error: "account_conflict" } };

    let card: Awaited<ReturnType<AccountsBackend["createCard"]>>;
    try {
      card = await backend!.createCard({ ...ctx, userId, newAccount, employee, personal });
    } catch (err) {
      card = { error: { code: "unknown", message: (err as Error).message } };
    }
    if ("error" in card) {
      // Compensation: an account opened for this card must not outlive it.
      if (newAccount)
        await backend!.deleteUser(userId).catch(() => console.error("account_compensation_failed"));
      const { code, message } = card.error;
      // Database messages for check/not-null/raise are Turkish and safe to show; others are generic.
      return {
        status: 400,
        body: { error: "save_failed", code, message: code === "unknown" ? "" : message },
      };
    }

    if (!newAccount) {
      // An existing account has its own password: no code to defer, so it hears now.
      tellAdded(ctx, email);
      return { status: 201, body: { id: card.id, account: "linked" } };
    }
    if (!notifyNow) return { status: 201, body: { id: card.id, account: "created" } };
    const notice = await notify(ctx, card.id).catch((err: Error) => {
      console.error("account_notice_failed", err.message);
      return "send_failed" as const;
    });
    return { status: 201, body: { id: card.id, account: "created", notice } };
  }

  app.post("/:slug/employees", async (c) => {
    if (!backend || !tempCodeSecret) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const body = await c.req.json().catch(() => null);
    // The import mark is this server's to set.
    if (isObject(body) && isObject(body.employee)) delete body.employee.imported;
    const r = await createOne(ctx, body, true);
    return c.json(r.body, r.status);
  });

  // Excel import (PR 2.3): up to IMPORT rows per call, one after another, no notice sent.
  app.post("/:slug/employees/import", async (c) => {
    if (!backend || !tempCodeSecret) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const body = await c.req.json().catch(() => null);
    const rows = isObject(body) && Array.isArray(body.rows) ? body.rows : null;
    if (!rows || rows.length === 0 || rows.length > IMPORT)
      return c.json({ error: "validation" }, 400);
    const results: Created["body"][] = [];
    // Marked so that flows for new hires do not start for a whole imported staff.
    for (const row of rows) {
      const marked =
        isObject(row) && isObject(row.employee)
          ? { ...row, employee: { ...row.employee, imported: true } }
          : row;
      results.push((await createOne(ctx, marked, false)).body);
    }
    return c.json({ results });
  });

  app.post("/:slug/employees/:employeeId/temp-code", async (c) => {
    if (!backend || !tempCodeSecret) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const employeeId = c.req.param("employeeId");
    if (!UUID.test(employeeId)) return c.json({ error: "not_found" }, 404);
    const notice = await notify(ctx, employeeId);
    if (!notice) return c.json({ error: "not_found" }, 404);
    return c.json({ notice });
  });

  app.post("/:slug/employees/:employeeId/account", async (c) => {
    if (!backend || !tempCodeSecret) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const employeeId = c.req.param("employeeId");
    const card = UUID.test(employeeId)
      ? await backend.cardWithoutAccount(ctx.actorId, ctx.tenantId, employeeId)
      : null;
    if (!card) return c.json({ error: "not_found" }, 404);
    const { email, phone, fullName } = card;
    if (!phone || !PHONE.test(phone)) return c.json({ error: "phone_missing" }, 400);

    const match = await backend.resolveAccount(email, phone);
    const newAccount = match.result === "new";
    const userId = newAccount
      ? await backend.createUser({ email, phone, fullName })
      : match.result === "existing"
        ? match.userId
        : null;
    if (!userId) return c.json({ error: "account_conflict" }, 409);
    let linked: Awaited<ReturnType<AccountsBackend["linkAccount"]>> | null = null;
    try {
      linked = await backend.linkAccount({ ...ctx, employeeId, userId, newAccount });
    } finally {
      // Compensation: an account opened for this card must not outlive it.
      if (newAccount && linked !== "ok")
        await backend.deleteUser(userId).catch(() => console.error("account_compensation_failed"));
    }
    if (linked === "taken") return c.json({ error: "account_conflict" }, 409);
    if (linked === "not_found") return c.json({ error: "not_found" }, 404);
    if (!newAccount) {
      tellAdded(ctx, email);
      return c.json({ account: "linked" }, 201);
    }
    const notice = await notify(ctx, employeeId).catch((err: Error) => {
      console.error("account_notice_failed", err.message);
      return "send_failed" as const;
    });
    return c.json({ account: "created", notice }, 201);
  });

  app.post("/:slug/employees/:employeeId/login-phone", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const employeeId = c.req.param("employeeId");
    if (!UUID.test(employeeId)) return c.json({ error: "not_found" }, 404);
    const r = await backend.setLoginPhone(ctx.actorId, ctx.tenantId, employeeId);
    if (r === "taken") return c.json({ error: "phone_taken" }, 409);
    if (r === "not_found") return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/:slug/account-notices", async (c) => {
    if (!backend || !tempCodeSecret) return c.json({ error: "unavailable" }, 503);
    const ctx = await context(c);
    if (ctx === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    if (ctx === "forbidden") return c.json({ error: "forbidden" }, 403);
    const body = await c.req.json().catch(() => null);
    const asked = isObject(body) ? body.ids : undefined;
    if (
      asked !== undefined &&
      !(Array.isArray(asked) && asked.every((id) => typeof id === "string" && UUID.test(id)))
    )
      return c.json({ error: "invalid" }, 400);
    // Only ever a part of those who wait: an id from elsewhere sends nothing.
    const waiting = await backend.unnotified(ctx.actorId, ctx.tenantId);
    const chosen = asked && new Set(asked as string[]);
    const ids = chosen ? waiting.filter((id) => chosen.has(id)) : waiting;
    const counts: Record<Notice, number> = { sent: 0, no_email: 0, send_failed: 0 };
    // shortcut: 25 per click, spaced for the Resend free-tier rate (2/s); a queue when imports grow.
    for (const [i, id] of ids.slice(0, BULK).entries()) {
      if (i > 0) await sleep(600);
      const n = await notify(ctx, id).catch(() => "send_failed" as const);
      if (n) counts[n]++;
    }
    return c.json({ ...counts, remaining: Math.max(ids.length - BULK, 0) });
  });

  return app;
}
