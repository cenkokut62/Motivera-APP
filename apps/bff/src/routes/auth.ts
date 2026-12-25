import {
  loginSchema,
  mobileLoginSchema,
  recoverSchema,
  resendCodeSchema,
  changePasswordSchema,
  ownerTransferSchema,
  setPasswordSchema,
  tempLoginSchema,
  tenantSlugSchema,
} from "@motivera/shared";
import { type Context, Hono } from "hono";
import { BREACHED_MESSAGE } from "../breached";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";
import type { SendSms } from "../sms";
import { type TenantInviteBackend, acceptInviteRoutes } from "./tenant-invite";
import { newTempCode, newTicket, sha256, tempCodeHash } from "../temp-code";
import { verifyTurnstile } from "../turnstile";

export type SignInResult =
  | { userId: string; accessToken: string; refreshToken: string }
  | { error: "invalid_credentials" | "email_not_confirmed" | "captcha_failed" | "rate_limited" };

/** Everything panel sign-in needs from Supabase; the real one is in supabase-backend.ts, tests pass a fake. */
export interface AuthBackend {
  tenantName(slug: string): Promise<string | null>;
  lockedUntil(email: string): Promise<Date | null>;
  recordFailure(email: string): Promise<{ lockedUntil: Date | null; notify: boolean }>;
  recordSuccess(email: string): Promise<void>;
  /** One of email or phone (E.164). */
  signIn(input: {
    email?: string;
    phone?: string;
    password: string;
    captchaToken: string;
    userAgent?: string;
  }): Promise<SignInResult>;
  /** Temporary code check (doc §6); "ok" stores the set-password ticket. */
  verifyTempCode(input: {
    email?: string;
    phone?: string;
    codeHash: string;
    ticketHash: string;
  }): Promise<"ok" | "invalid" | "revoked">;
  /** The account behind a live set-password ticket, else null. */
  ticketUser(ticketHash: string): Promise<string | null>;
  setPassword(userId: string, password: string): Promise<"ok" | "weak_password">;
  /**
   * The person changes their own password with their own session: that session stays open (an admin
   * update would close every session of the person). "reauth_needed" when the project asks for a recent sign-in.
   */
  setOwnPassword(
    accessToken: string,
    password: string,
  ): Promise<"ok" | "weak_password" | "reauth_needed">;
  /** Password set: the code and the ticket go. */
  finishTempCode(userId: string): Promise<void>;
  /** Whether the account has a personnel card that has not left: mobile is for card holders. */
  hasMobileCard(userId: string): Promise<boolean>;
  /** New code for the account still waiting for its password behind this phone, else null. */
  resendTempCode(
    phone: string,
    codeHash: string,
  ): Promise<{ userId: string; phone: string; tenantName: string } | null>;
  /** 30-minute reset code for an account that has a password and a card, else null (PR 2.4c). */
  resetPasswordCode(
    phone: string,
    codeHash: string,
  ): Promise<{ userId: string; phone: string; tenantName: string } | null>;
  markNotified(userId: string, error: "send_failed" | null, smsOrderId?: string): Promise<void>;
  /** Whether this session has panel.access in at least one tenant. */
  hasPanel(accessToken: string): Promise<boolean>;
  /** Whether this session's user is HQ staff (2FA comes after, in the HQ app). */
  hqAccess(accessToken: string): Promise<boolean>;
  /** The signed-in account behind a session token (e-mail, or phone without "+"), else null. */
  sessionUser(
    accessToken: string,
  ): Promise<{ userId: string; email: string | null; phone: string | null } | null>;
  signOut(accessToken: string): Promise<void>;
  /** Asks a colleague to take over the firm (start_owner_transfer); the database checks the owner and the person. */
  startOwnerTransfer(
    accessToken: string,
    userId: string,
    slug: string,
    employeeId: string,
  ): Promise<{ until: string } | { error: "forbidden" } | { error: "refused"; message: string }>;
  recover(input: {
    email: string;
    captchaToken: string;
    redirectTo: string;
  }): Promise<"ok" | "captcha_failed" | "rate_limited">;
}

const CAPTCHA_FIELD = {
  error: "validation",
  fields: { turnstileToken: "Güvenlik doğrulaması başarısız, tekrar deneyin" },
} as const;

const fmt = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "short",
  timeStyle: "short",
});

export function authRoutes(
  backend: AuthBackend | null,
  sendMail: SendMail | null,
  panelUrl: string,
  hqUrl: string,
  now?: () => number,
  tempCodeSecret?: string,
  sendSms: SendSms | null = null,
  turnstileSecret?: string,
  invites: TenantInviteBackend | null = null,
  breached?: (password: string) => Promise<boolean>,
) {
  const app = new Hono();
  const resendIpLimit = createRateLimiter(10, 60 * 60 * 1000, now);
  const resendPhoneLimit = createRateLimiter(3, 60 * 60 * 1000, now); // decision 2026-12-16
  const setPasswordLimit = createRateLimiter(20, 15 * 60 * 1000, now);
  const loginLimit = createRateLimiter(30, 15 * 60 * 1000, now); // per IP, on top of the per-address lock
  const recoverIpLimit = createRateLimiter(5, 60 * 60 * 1000, now);
  const recoverEmailLimit = createRateLimiter(3, 60 * 60 * 1000, now);

  app.use(async (c, next) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    await next();
  });

  const validationError = (issues: { path: PropertyKey[]; message: string }[]) => {
    const fields: Record<string, string> = {};
    for (const issue of issues) fields[String(issue.path[0])] ??= issue.message;
    return { error: "validation", fields };
  };

  /**
   * Lock, captcha and credential checks shared by every sign-in; a Response means stop.
   * With allowCode, six digits that are not the password are tried as the temporary code
   * (no real password is six digits: the policy asks for 10+). A wrong code answers exactly
   * like a wrong password and counts toward the same lock.
   */
  async function signInWithLock(
    c: Context,
    input: { email?: string; phone?: string; password: string; turnstileToken: string },
    resetUrl: string,
    allowCode = false,
  ) {
    if (!loginLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);
    const { email, phone, password, turnstileToken } = input;
    // The lock counter is keyed by the identifier the person typed (hashed in the database).
    const key = (email ?? phone)!;

    const lockedUntil = await backend!.lockedUntil(key);
    if (lockedUntil) return c.json({ error: "locked", until: lockedUntil.toISOString() }, 429);

    const result = await backend!
      .signIn({
        email,
        phone,
        password,
        captchaToken: turnstileToken,
        userAgent: c.req.header("user-agent")?.slice(0, 300),
      })
      .catch(() => null);
    if (!result) {
      // An Auth error we do not map (outage, config): the person can retry, nothing is wrong with them.
      console.error("sign_in_failed");
      return c.json({ error: "unavailable" }, 503);
    }
    if ("error" in result) {
      if (result.error === "captcha_failed") return c.json(CAPTCHA_FIELD, 400);
      if (result.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
      if (result.error === "email_not_confirmed")
        return c.json({ error: "email_not_confirmed" }, 403);

      if (allowCode && tempCodeSecret && /^\d{6}$/.test(password)) {
        const ticket = newTicket();
        const r = await backend!.verifyTempCode({
          email,
          phone,
          codeHash: tempCodeHash(tempCodeSecret, password),
          ticketHash: sha256(ticket),
        });
        if (r === "ok") {
          await backend!.recordSuccess(key);
          return { ticket };
        }
        // Event names only, no identifier (CLAUDE.md rule 10).
        console.info(r === "revoked" ? "temp_code_revoked" : "temp_code_fail");
      }

      const failure = await backend!.recordFailure(key);
      if (failure.lockedUntil && allowCode && /^\d{6}$/.test(password))
        console.info("temp_code_locked");
      // Not awaited: the answer must not take longer when the address has an account.
      if (failure.notify && failure.lockedUntil && sendMail && email)
        void sendMail(email, "login_locked", {
          lockedUntil: fmt.format(failure.lockedUntil),
          resetUrl,
        }).catch((err: Error) => console.error("login: lock e-mail failed", err.message));
      if (failure.lockedUntil)
        return c.json({ error: "locked", until: failure.lockedUntil.toISOString() }, 429);
      return c.json({ error: "invalid_credentials" }, 401);
    }

    await backend!.recordSuccess(key);
    return result;
  }

  app.route(
    "/tenant-invite",
    acceptInviteRoutes(
      invites,
      (c, input) => signInWithLock(c, input, `${panelUrl}/sifremi-unuttum`),
      now,
      breached,
    ),
  );

  app.post("/login", async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const result = await signInWithLock(c, parsed.data, `${panelUrl}/sifremi-unuttum`, true);
    if (result instanceof Response) return result;
    // Correct temporary code: no session until the person sets their own password.
    if ("ticket" in result) return c.json({ status: "set_password", ticket: result.ticket });

    if (!(await backend!.hasPanel(result.accessToken))) {
      // Valid account, but not a panel user of any tenant: end the session we just opened.
      await backend!.signOut(result.accessToken).catch(() => undefined);
      return c.json({ error: "no_access" }, 403);
    }
    return c.json({
      session: { access_token: result.accessToken, refresh_token: result.refreshToken },
    });
  });

  // HQ: the session is aal1 here; the HQ app asks for the TOTP code before anything loads.
  app.post("/hq/login", async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const result = await signInWithLock(c, parsed.data, `${hqUrl}/sifremi-unuttum`);
    if (result instanceof Response) return result;
    if ("ticket" in result) throw new Error("hq login: unexpected ticket");

    if (!(await backend!.hqAccess(result.accessToken))) {
      await backend!.signOut(result.accessToken).catch(() => undefined);
      // Same answer as a wrong password: the HQ address must not confirm who has an account.
      return c.json({ error: "invalid_credentials" }, 401);
    }
    return c.json({
      session: { access_token: result.accessToken, refresh_token: result.refreshToken },
    });
  });

  // Mobile first sign-in by phone. The session comes only after set-password and a normal login.
  // shortcut: untested with a real phone account until the mobile app (PR 2.4) exists.
  app.post("/temp-login", async (c) => {
    const parsed = tempLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const { phone, code, turnstileToken } = parsed.data;
    const result = await signInWithLock(
      c,
      { phone, password: code, turnstileToken },
      `${panelUrl}`,
      true,
    );
    if (result instanceof Response) return result;
    if ("ticket" in result) return c.json({ status: "set_password", ticket: result.ticket });
    // A six-digit real password cannot exist; never hand out a session from this endpoint.
    await backend!.signOut(result.accessToken).catch(() => undefined);
    return c.json({ error: "invalid_credentials" }, 401);
  });

  // Mobile sign-in (PR 2.4a): phone + password, or phone + the temporary code in the same field.
  app.post("/mobile/login", async (c) => {
    const parsed = mobileLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const result = await signInWithLock(c, parsed.data, panelUrl, true);
    if (result instanceof Response) return result;
    if ("ticket" in result) return c.json({ status: "set_password", ticket: result.ticket });
    if (!(await backend!.hasMobileCard(result.userId))) {
      await backend!.signOut(result.accessToken).catch(() => undefined);
      return c.json({ error: "no_card" }, 403);
    }
    return c.json({
      session: { access_token: result.accessToken, refresh_token: result.refreshToken },
    });
  });

  /**
   * "Kodu tekrar gönder" and "Şifremi unuttum" (PR 2.4a, 2.4c): a code by SMS, signed in with
   * /mobile/login like the first-login code. Both share the limits (3 per number, 10 per IP an
   * hour) and always answer ok, so they never tell whether a number has an account; the SMS goes
   * out after the answer. With reset, an account without a password gets its first-login code.
   */
  function smsCodeRoute(reset: boolean) {
    return async (c: Context) => {
      if (!turnstileSecret || !tempCodeSecret || !sendSms)
        return c.json({ error: "unavailable" }, 503);
      const parsed = resendCodeSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
      const ip = clientIp((n) => c.req.header(n));
      if (!(await verifyTurnstile(turnstileSecret, parsed.data.turnstileToken, ip)))
        return c.json(CAPTCHA_FIELD, 400);
      const { phone } = parsed.data;
      if (!resendIpLimit(ip) || !resendPhoneLimit(phone)) return c.json({ ok: true });
      void (async () => {
        const code = newTempCode();
        const hash = tempCodeHash(tempCodeSecret, code);
        const resetFor = reset ? await backend!.resetPasswordCode(phone, hash) : null;
        const issued = resetFor ?? (await backend!.resendTempCode(phone, hash));
        if (!issued) return;
        try {
          const orderId = await sendSms(
            `+${issued.phone.replace(/^\+/, "")}`,
            resetFor
              ? `${issued.tenantName} personel hesabınız için şifre yenileme kodunuz: ${code} (30 dakika geçerli). Kodu kimseyle paylaşmayın.`
              : `${issued.tenantName} personel hesabınız için yeni geçici kodunuz: ${code} (7 gün geçerli). Kodu kimseyle paylaşmayın.`,
          );
          await backend!.markNotified(issued.userId, null, orderId);
        } catch (err) {
          console.error("account_sms_failed", (err as Error).message);
          await backend!.markNotified(issued.userId, "send_failed");
        }
      })().catch((err: Error) => console.error("sms_code_failed", err.message));
      return c.json({ ok: true });
    };
  }

  app.post("/mobile/resend-code", smsCodeRoute(false));
  app.post("/mobile/forgot-password", smsCodeRoute(true));

  // The reset page sets the password straight through Supabase and asks here first, so that the
  // caller's address never reaches the leaked-password list.
  app.post("/password-check", async (c) => {
    if (!setPasswordLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);
    const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
    const password = body?.password;
    if (typeof password !== "string" || !password || password.length > 72)
      return c.json({ error: "validation" }, 400);
    return (await breached?.(password))
      ? c.json({ breached: true, message: BREACHED_MESSAGE })
      : c.json({ breached: false });
  });

  app.post("/set-password", async (c) => {
    if (!setPasswordLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);
    const parsed = setPasswordSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const v = validationError(parsed.error.issues);
      return v.fields.ticket ? c.json({ error: "invalid_ticket" }, 400) : c.json(v, 400);
    }
    const userId = await backend!.ticketUser(sha256(parsed.data.ticket));
    if (!userId) return c.json({ error: "invalid_ticket" }, 400);
    if (await breached?.(parsed.data.password))
      return c.json(validationError([{ path: ["password"], message: BREACHED_MESSAGE }]), 400);
    if ((await backend!.setPassword(userId, parsed.data.password)) === "weak_password")
      return c.json(
        validationError([
          { path: ["password"], message: "Bu şifre kabul edilmedi, başka bir şifre seçin" },
        ]),
        400,
      );
    await backend!.finishTempCode(userId);
    return c.json({ ok: true });
  });

  /**
   * "Şifremi değiştir" (Profilim, PR 2.4d). The current password is checked through the same
   * sign-in, lock and captcha as login; the session it opens is closed at once.
   */
  app.post("/change-password", async (c) => {
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const me = token ? await backend!.sessionUser(token) : null;
    if (!me) return c.json({ error: "unauthorized" }, 401);
    const parsed = changePasswordSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const { currentPassword, password, turnstileToken } = parsed.data;
    if (await breached?.(password))
      return c.json(validationError([{ path: ["password"], message: BREACHED_MESSAGE }]), 400);
    const result = await signInWithLock(
      c,
      me.email
        ? { email: me.email, password: currentPassword, turnstileToken }
        : { phone: `+${me.phone}`, password: currentPassword, turnstileToken },
      `${panelUrl}`,
    );
    if (result instanceof Response) {
      if (result.status !== 401) return result;
      return c.json(
        validationError([{ path: ["currentPassword"], message: "Mevcut şifre yanlış" }]),
        400,
      );
    }
    if ("ticket" in result) throw new Error("change-password: unexpected ticket");
    // The sign-in above only proved the current password (and used the captcha); its session goes.
    await backend!.signOut(result.accessToken).catch(() => undefined);
    let changed = await backend!.setOwnPassword(token!, password);
    let sessionEnded = false;
    if (changed === "reauth_needed") {
      // The project wants a recent sign-in for own changes: the admin path works but closes every session.
      changed = await backend!.setPassword(me.userId, password);
      sessionEnded = true;
    }
    if (changed === "weak_password")
      return c.json(
        validationError([
          { path: ["password"], message: "Bu şifre kabul edilmedi, başka bir şifre seçin" },
        ]),
        400,
      );
    return c.json(sessionEnded ? { ok: true, sessionEnded: true } : { ok: true });
  });

  /** "Sahipliği devret" (Firma profili, doc §5): the owner's password again, then the request to the new owner. */
  app.post("/owner-transfer", async (c) => {
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const me = token ? await backend!.sessionUser(token) : null;
    if (!me?.email) return c.json({ error: "unauthorized" }, 401);
    const parsed = ownerTransferSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const { slug, employeeId, password, turnstileToken } = parsed.data;
    const result = await signInWithLock(c, { email: me.email, password, turnstileToken }, panelUrl);
    if (result instanceof Response) {
      if (result.status !== 401) return result;
      return c.json(validationError([{ path: ["password"], message: "Şifre yanlış" }]), 400);
    }
    if ("ticket" in result) throw new Error("owner-transfer: unexpected ticket");
    // The sign-in only proved the password; its session goes.
    await backend!.signOut(result.accessToken).catch(() => undefined);
    const started = await backend!.startOwnerTransfer(token!, me.userId, slug, employeeId);
    if ("until" in started) return c.json(started);
    if (started.error === "forbidden") return c.json({ error: "forbidden" }, 403);
    return c.json(validationError([{ path: ["employeeId"], message: started.message }]), 400);
  });

  // Always answers ok (unless the captcha fails), so it never tells whether an address has an account.
  async function recover(
    c: Context,
    input: { email: string; turnstileToken: string },
    redirectTo: string,
  ) {
    const { email, turnstileToken } = input;
    if (!recoverIpLimit(clientIp((n) => c.req.header(n))) || !recoverEmailLimit(email))
      return c.json({ ok: true });
    const r = await backend!.recover({ email, captchaToken: turnstileToken, redirectTo });
    if (r === "captcha_failed") return c.json(CAPTCHA_FIELD, 400);
    return c.json({ ok: true });
  }

  app.post("/recover", async (c) => {
    const parsed = recoverSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    return recover(c, parsed.data, panelUrl);
  });

  app.post("/hq/recover", async (c) => {
    const parsed = recoverSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    return recover(c, parsed.data, hqUrl);
  });

  return app;
}

/** GET /v1/tenants/:slug/public: what the sign-in page shows before login (the name only). */
export function tenantPublicRoutes(backend: AuthBackend | null, now?: () => number) {
  const app = new Hono();
  const limit = createRateLimiter(120, 60 * 60 * 1000, now);
  app.get("/:slug/public", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const slug = tenantSlugSchema.safeParse(c.req.param("slug"));
    const name = slug.success ? await backend.tenantName(slug.data) : null;
    return name ? c.json({ name }) : c.json({ error: "not_found" }, 404);
  });
  return app;
}
