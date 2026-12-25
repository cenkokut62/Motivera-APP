import { TERMS_VERSION, signupSchema, tenantSlugSchema } from "@motivera/shared";
import { Hono } from "hono";
import { emailDomain, isDisposableDomain, isPersonalDomain } from "../email-domains";
import { BREACHED_MESSAGE } from "../breached";
import { clientIp } from "../client-ip";
import { createRateLimiter } from "../rate-limit";

export type SignUpResult =
  { userId: string } | { error: "email_taken" | "captcha_failed" | "rate_limited" };

/** Everything signup needs from Supabase; the real one is in supabase-backend.ts, tests pass a fake. */
export interface SignupBackend {
  conflicts(slug: string, phone: string, emailDomain: string): Promise<string[]>;
  signUp(input: {
    email: string;
    password: string;
    fullName: string;
    captchaToken: string;
    redirectTo: string;
  }): Promise<SignUpResult>;
  createTenant(input: {
    userId: string;
    companyName: string;
    slug: string;
    phone: string;
    emailDomain: string;
    isPersonalEmail: boolean;
    employeeRange: string;
    sector: string;
    title: string;
    referralSource: string | null;
    termsVersion: string;
    marketingConsent: boolean;
  }): Promise<void>;
  deleteUser(userId: string): Promise<void>;
}

const ABUSE_MESSAGE =
  "Bu telefon numarası veya e-posta alan adıyla daha önce deneme hesabı açılmış. Yardım için destek@motivera.app adresine yazın.";

export function signupRoutes(
  backend: SignupBackend | null,
  panelUrl: string,
  now?: () => number,
  breached?: (password: string) => Promise<boolean>,
) {
  const app = new Hono();
  const signupLimit = createRateLimiter(3, 60 * 60 * 1000, now); // doc §16: 3 signups per IP per hour
  const slugLimit = createRateLimiter(60, 60 * 60 * 1000, now);

  app.use(async (c, next) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    await next();
  });

  app.get("/slug-available", async (c) => {
    if (!slugLimit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const slug = tenantSlugSchema.safeParse(c.req.query("slug") ?? "");
    if (!slug.success) return c.json({ available: false, reason: slug.error.issues[0]?.message });
    const taken = (await backend!.conflicts(slug.data, "", "")).includes("slug");
    return c.json({ available: !taken, reason: taken ? "Bu adres alınmış" : undefined });
  });

  app.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
      return c.json({ error: "validation", fields }, 400);
    }
    const d = parsed.data;
    if (d.website) return c.json({ ok: true }, 201); // honeypot: look successful, do nothing

    const domain = emailDomain(d.email);
    if (isDisposableDomain(domain))
      return c.json(
        { error: "validation", fields: { email: "Geçici e-posta adresleri kabul edilmiyor" } },
        400,
      );

    // Before the hourly count: picking a leaked password must not use up one of the three tries.
    if (await breached?.(d.password))
      return c.json({ error: "validation", fields: { password: BREACHED_MESSAGE } }, 400);

    if (!signupLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);

    const personal = isPersonalDomain(domain);
    const conflicts = await backend!.conflicts(d.slug, d.phone, personal ? "" : domain);
    if (conflicts.includes("slug"))
      return c.json(
        { error: "conflict", fields: { slug: "Bu adres alınmış, başka bir adres seçin" } },
        409,
      );
    if (conflicts.length) return c.json({ error: "conflict", message: ABUSE_MESSAGE }, 409);

    const user = await backend!.signUp({
      email: d.email,
      password: d.password,
      fullName: d.fullName,
      captchaToken: d.turnstileToken,
      redirectTo: `${panelUrl}/${d.slug}`,
    });
    if ("error" in user) {
      if (user.error === "captcha_failed")
        return c.json(
          {
            error: "validation",
            fields: { turnstileToken: "Güvenlik doğrulaması başarısız, tekrar deneyin" },
          },
          400,
        );
      if (user.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
      return c.json(
        {
          error: "conflict",
          fields: { email: "Bu e-posta adresiyle kayıt yapılamıyor. Hesabınız varsa giriş yapın." },
        },
        409,
      );
    }

    try {
      await backend!.createTenant({
        userId: user.userId,
        companyName: d.companyName,
        slug: d.slug,
        phone: d.phone,
        emailDomain: domain,
        isPersonalEmail: personal,
        employeeRange: d.employeeRange,
        sector: d.sector,
        title: d.title,
        referralSource: d.referralSource ?? null,
        termsVersion: TERMS_VERSION,
        marketingConsent: d.marketingConsent,
      });
    } catch (err) {
      // Lost a race on slug/phone/domain (or a DB error): remove the fresh auth user so the e-mail can sign up again.
      await backend!.deleteUser(user.userId).catch(() => undefined);
      const unique = (err as { code?: string }).code === "23505";
      if (unique) return c.json({ error: "conflict", message: ABUSE_MESSAGE }, 409);
      console.error("signup: tenant creation failed", (err as { code?: string }).code ?? "unknown");
      return c.json({ error: "internal" }, 500);
    }

    return c.json({ ok: true }, 201);
  });

  return app;
}
