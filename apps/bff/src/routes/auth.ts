import {
  hqLoginSchema,
  hqRecoverSchema,
  loginSchema,
  recoverSchema,
  tenantSlugSchema,
} from "@motivera/shared";
import { type Context, Hono } from "hono";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";

export type SignInResult =
  | { userId: string; accessToken: string; refreshToken: string }
  | { error: "invalid_credentials" | "email_not_confirmed" | "captcha_failed" | "rate_limited" };

/** Everything panel sign-in needs from Supabase; the real one is in supabase-backend.ts, tests pass a fake. */
export interface AuthBackend {
  tenantName(slug: string): Promise<string | null>;
  lockedUntil(email: string): Promise<Date | null>;
  recordFailure(email: string): Promise<{ lockedUntil: Date | null; notify: boolean }>;
  recordSuccess(email: string): Promise<void>;
  signIn(input: { email: string; password: string; captchaToken: string }): Promise<SignInResult>;
  /** The tenant name when this session has panel.access in the tenant, else null. */
  panelAccess(accessToken: string, slug: string): Promise<string | null>;
  /** Whether this session's user is HQ staff (2FA comes after, in the HQ app). */
  hqAccess(accessToken: string): Promise<boolean>;
  signOut(accessToken: string): Promise<void>;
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
) {
  const app = new Hono();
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

  /** Lock, captcha and credential checks shared by panel and HQ sign-in; a Response means stop. */
  async function signInWithLock(
    c: Context,
    input: { email: string; password: string; turnstileToken: string },
    resetUrl: string,
  ) {
    if (!loginLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);
    const { email, password, turnstileToken } = input;

    const lockedUntil = await backend!.lockedUntil(email);
    if (lockedUntil) return c.json({ error: "locked", until: lockedUntil.toISOString() }, 429);

    const result = await backend!.signIn({ email, password, captchaToken: turnstileToken });
    if ("error" in result) {
      if (result.error === "captcha_failed") return c.json(CAPTCHA_FIELD, 400);
      if (result.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
      if (result.error === "email_not_confirmed")
        return c.json({ error: "email_not_confirmed" }, 403);

      const failure = await backend!.recordFailure(email);
      // Not awaited: the answer must not take longer when the address has an account.
      if (failure.notify && failure.lockedUntil && sendMail)
        void sendMail(email, "login_locked", {
          lockedUntil: fmt.format(failure.lockedUntil),
          resetUrl,
        }).catch((err: Error) => console.error("login: lock e-mail failed", err.message));
      if (failure.lockedUntil)
        return c.json({ error: "locked", until: failure.lockedUntil.toISOString() }, 429);
      return c.json({ error: "invalid_credentials" }, 401);
    }

    await backend!.recordSuccess(email);
    return result;
  }

  app.post("/login", async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const { slug } = parsed.data;
    const result = await signInWithLock(c, parsed.data, `${panelUrl}/${slug}/sifremi-unuttum`);
    if (result instanceof Response) return result;

    const tenantName = await backend!.panelAccess(result.accessToken, slug);
    if (!tenantName) {
      // Valid account, but not a panel user of this tenant: end the session we just opened.
      await backend!.signOut(result.accessToken).catch(() => undefined);
      return c.json({ error: "no_access" }, 403);
    }
    return c.json({
      session: { access_token: result.accessToken, refresh_token: result.refreshToken },
      tenant: { name: tenantName },
    });
  });

  // HQ: the session is aal1 here; the HQ app asks for the TOTP code before anything loads.
  app.post("/hq/login", async (c) => {
    const parsed = hqLoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(validationError(parsed.error.issues), 400);
    const result = await signInWithLock(c, parsed.data, `${hqUrl}/sifremi-unuttum`);
    if (result instanceof Response) return result;

    if (!(await backend!.hqAccess(result.accessToken))) {
      await backend!.signOut(result.accessToken).catch(() => undefined);
      // Same answer as a wrong password: the HQ address must not confirm who has an account.
      return c.json({ error: "invalid_credentials" }, 401);
    }
    return c.json({
      session: { access_token: result.accessToken, refresh_token: result.refreshToken },
    });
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
    return recover(c, parsed.data, `${panelUrl}/${parsed.data.slug}`);
  });

  app.post("/hq/recover", async (c) => {
    const parsed = hqRecoverSchema.safeParse(await c.req.json().catch(() => null));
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
