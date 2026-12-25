import {
  type AcceptInviteData,
  TERMS_VERSION,
  acceptInviteAccountSchema,
  acceptInviteSchema,
  tenantInviteSchema,
} from "@motivera/shared";
import { type Context, Hono } from "hono";
import { BREACHED_MESSAGE } from "../breached";
import { clientIp } from "../client-ip";
import { emailDomain, isDisposableDomain, isPersonalDomain } from "../email-domains";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";
import { newTicket, sha256 } from "../temp-code";
import type { AuthBackend } from "./auth";
import type { HqPermissionCheck } from "./hq-sms";

export interface TenantInviteBackend {
  /** "slug" and/or "email_domain" when taken (doc §14.4). */
  conflicts(slug: string, emailDomain: string): Promise<string[]>;
  create(input: {
    actorId: string;
    companyName: string;
    slug: string;
    ownerName: string;
    ownerEmail: string;
    tokenHash: string;
  }): Promise<{ id: string } | { error: "slug" | "invited" }>;
  /** Puts a new link in place of the old one; null when the invite is gone. */
  renew(
    actorId: string,
    id: string,
    tokenHash: string,
  ): Promise<
    { companyName: string; ownerName: string; ownerEmail: string } | { error: "slug" } | null
  >;
  /** The live invite behind a link, else null. */
  find(tokenHash: string): Promise<{
    companyName: string;
    slug: string;
    ownerName: string;
    ownerEmail: string;
    hasAccount: boolean;
    hasPhone: boolean;
  } | null>;
  createUser(input: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<{ userId: string } | { error: "email_exists" | "weak_password" }>;
  /** Opens the firm and returns its address. */
  accept(input: {
    tokenHash: string;
    userId: string;
    phone: string | null;
    emailDomain: string;
    isPersonalEmail: boolean;
    employeeRange: string;
    sector: string;
    title: string;
    termsVersion: string;
    marketingConsent: boolean;
  }): Promise<string>;
  deleteUser(userId: string): Promise<void>;
}

function validationError(issues: { path: PropertyKey[]; message: string }[]) {
  const fields: Record<string, string> = {};
  for (const issue of issues) fields[String(issue.path[0])] ??= issue.message;
  return { error: "validation", fields };
}

const SLUG_TAKEN = "Bu adres alınmış, başka bir adres seçin";

/**
 * HQ invites a firm's owner (bearer: HQ session with hq.tenants.manage).
 * POST /v1/hq/tenant-invites             {companyName, slug, ownerName, ownerEmail}
 * POST /v1/hq/tenant-invites/:id/resend  a new link, the old one stops working
 * The link goes to the owner's e-mail only: whoever has it can open the account, so no answer or log holds it.
 */
export function hqTenantInviteRoutes(
  backend: TenantInviteBackend | null,
  can: HqPermissionCheck | null,
  auth: Pick<AuthBackend, "sessionUser"> | null,
  sendMail: SendMail | null,
  panelUrl: string,
  now?: () => number,
) {
  const app = new Hono();
  const limit = createRateLimiter(60, 60 * 60 * 1000, now);

  const check = async (c: Context) => {
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!backend || !can || !auth) return { status: 503, error: "unavailable" } as const;
    if (!token) return { status: 401, error: "unauthorized" } as const;
    if (!(await can(token, "hq.tenants.manage")))
      return { status: 403, error: "forbidden" } as const;
    const me = await auth.sessionUser(token);
    if (!me) return { status: 401, error: "unauthorized" } as const;
    if (!sendMail) return { status: 503, error: "mail_off" } as const;
    if (!limit(me.userId)) return { status: 429, error: "rate_limited" } as const;
    return { actorId: me.userId, backend, sendMail };
  };

  /** False when the mail did not leave; the invite stays and HQ sends it again. */
  const send = (
    mail: SendMail,
    i: { companyName: string; ownerName: string; ownerEmail: string },
    token: string,
  ) =>
    mail(i.ownerEmail, "tenant_invite", {
      ownerName: i.ownerName,
      companyName: i.companyName,
      // After "#": the browser sends it to no server, so it is in no access log.
      inviteUrl: `${panelUrl}/davet#${token}`,
    }).then(
      () => true,
      (err: Error) => {
        console.error("tenant_invite_email_failed", err.message);
        return false;
      },
    );

  app.post("/tenant-invites", async (c) => {
    const caller = await check(c);
    if ("error" in caller) return c.json({ error: caller.error }, caller.status);
    const parsed = tenantInviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const d = parsed.data;
    const domain = emailDomain(d.ownerEmail);
    if (isDisposableDomain(domain))
      return c.json(
        { error: "validation", fields: { ownerEmail: "Geçici e-posta adresleri kabul edilmiyor" } },
        400,
      );

    const conflicts = await caller.backend.conflicts(
      d.slug,
      isPersonalDomain(domain) ? "" : domain,
    );
    const fields: Record<string, string> = {};
    if (conflicts.includes("slug")) fields.slug = SLUG_TAKEN;
    if (conflicts.includes("email_domain"))
      fields.ownerEmail = "Bu e-posta alan adıyla açılmış bir firma var";
    if (Object.keys(fields).length) return c.json({ error: "conflict", fields }, 409);

    const token = newTicket();
    const made = await caller.backend.create({
      ...d,
      actorId: caller.actorId,
      tokenHash: sha256(token),
    });
    if ("error" in made)
      return c.json(
        {
          error: "conflict",
          fields:
            made.error === "slug"
              ? { slug: SLUG_TAKEN }
              : {
                  ownerEmail:
                    "Bu adrese gönderilmiş bir davet var. Listeden yeniden gönderebilirsiniz",
                },
        },
        409,
      );
    return c.json({ sent: await send(caller.sendMail, d, token) }, 201);
  });

  app.post("/tenant-invites/:id{[0-9a-f-]{36}}/resend", async (c) => {
    const caller = await check(c);
    if ("error" in caller) return c.json({ error: caller.error }, caller.status);
    const token = newTicket();
    const invite = await caller.backend.renew(caller.actorId, c.req.param("id"), sha256(token));
    if (!invite) return c.json({ error: "not_found" }, 404);
    if ("error" in invite) return c.json({ error: "slug_taken" }, 409);
    return c.json({ sent: await send(caller.sendMail, invite, token) });
  });

  return app;
}

type SignIn = (
  c: Context,
  input: { email: string; password: string; turnstileToken: string },
) => Promise<
  Response | { userId: string; accessToken: string; refreshToken: string } | { ticket: string }
>;

/**
 * The invited owner, not signed in; mounted under /v1/auth/tenant-invite.
 * POST /        {token}: what the page shows
 * POST /accept  the owner's own details: opens the account (or checks the password of the one they have) and the firm
 */
export function acceptInviteRoutes(
  backend: TenantInviteBackend | null,
  signIn: SignIn,
  now?: () => number,
  breached?: (password: string) => Promise<boolean>,
) {
  const app = new Hono();
  const limit = createRateLimiter(30, 15 * 60 * 1000, now);

  app.use(async (c, next) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    await next();
  });
  const find = (body: unknown) => {
    const token = (body as { token?: unknown } | null)?.token;
    return typeof token === "string" ? backend!.find(sha256(token)) : null;
  };

  app.post("/", async (c) => {
    const invite = await find(await c.req.json().catch(() => null));
    if (!invite) return c.json({ error: "not_found" }, 404);
    return c.json(invite);
  });

  app.post("/accept", async (c) => {
    const body = await c.req.json().catch(() => null);
    const invite = await find(body);
    if (!invite) return c.json({ error: "not_found" }, 404);

    const parsed = invite.hasAccount
      ? (invite.hasPhone
          ? acceptInviteAccountSchema.omit({ phone: true })
          : acceptInviteAccountSchema
        ).safeParse(body)
      : acceptInviteSchema.safeParse(body);
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    // What the account already has was not asked.
    const d: Omit<AcceptInviteData, "fullName" | "phone"> &
      Partial<Pick<AcceptInviteData, "fullName" | "phone">> = parsed.data;
    const login = {
      email: invite.ownerEmail,
      password: d.password,
      turnstileToken: d.turnstileToken,
    };

    let userId: string;
    let session: { access_token: string; refresh_token: string } | null = null;
    if (invite.hasAccount) {
      const me = await signIn(c, login);
      if (me instanceof Response) return me;
      if ("ticket" in me) throw new Error("tenant invite: unexpected ticket");
      userId = me.userId;
      session = { access_token: me.accessToken, refresh_token: me.refreshToken };
    } else {
      if (await breached?.(d.password))
        return c.json({ error: "validation", fields: { password: BREACHED_MESSAGE } }, 400);
      const made = await backend!.createUser({
        email: invite.ownerEmail,
        password: d.password,
        fullName: d.fullName ?? invite.ownerName,
      });
      if ("error" in made)
        return made.error === "weak_password"
          ? c.json(
              { error: "validation", fields: { password: "Daha güçlü bir şifre belirleyin" } },
              400,
            )
          : // An account was opened after the page loaded: the page loads again and asks for its password.
            c.json({ error: "account_exists" }, 409);
      userId = made.userId;
    }

    let slug: string;
    try {
      const domain = emailDomain(invite.ownerEmail);
      slug = await backend!.accept({
        tokenHash: sha256(d.token),
        userId,
        phone: d.phone ?? null,
        emailDomain: domain,
        isPersonalEmail: isPersonalDomain(domain),
        employeeRange: d.employeeRange,
        sector: d.sector,
        title: d.title,
        termsVersion: TERMS_VERSION,
        marketingConsent: d.marketingConsent,
      });
    } catch (err) {
      // Only the account this request made; the invite is still there for another try.
      if (!invite.hasAccount) await backend!.deleteUser(userId).catch(() => undefined);
      const code = (err as { code?: string }).code;
      if (code === "P0002") return c.json({ error: "not_found" }, 404);
      if (code === "23505") return c.json({ error: "in_use" }, 409);
      console.error("tenant invite: accept failed", code ?? "unknown");
      return c.json({ error: "internal" }, 500);
    }

    // The firm is open whatever happens here: without a session the page sends the owner to sign in.
    if (!session) {
      const me = await signIn(c, login).catch(() => null);
      if (me && !(me instanceof Response) && "accessToken" in me)
        session = { access_token: me.accessToken, refresh_token: me.refreshToken };
    }
    return c.json({ slug, session }, 201);
  });

  return app;
}
