import { serverTexts } from "@motivera/shared";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { SendMail } from "./mail";
import { type AccountsBackend, accountsRoutes } from "./routes/accounts";
import { type AuthBackend, authRoutes, tenantPublicRoutes } from "./routes/auth";
import type { Polar } from "./polar";
import { type BankTransferBackend, bankTransferRoutes } from "./routes/bank-transfer";
import { type BillingBackend, billingRoutes, polarWebhookRoutes } from "./routes/billing";
import type { refreshRates } from "./exchange-rates";
import { refreshLists } from "./reference-lists";
import { clientIp } from "./client-ip";
import { createRateLimiter } from "./rate-limit";
import { hqListRoutes } from "./routes/hq-lists";
import { type LifecycleBackend, cronRoutes } from "./routes/cron";
import { type HqBillingBackend, hqBillingRoutes } from "./routes/hq-billing";
import { type PlansBackend, hqPlansRoutes } from "./routes/hq-plans";
import type { SendPush } from "./push";
import { type FirmApiBackend, firmApiRoutes } from "./routes/firm-api";
import { type OutboxBackend, outboxRoutes } from "./routes/outbox";
import { type ApprovalLinkBackend, approvalLinkRoutes } from "./routes/approval-link";
import { emailHookRoutes } from "./routes/email-hook";
import { hqEmailRoutes } from "./routes/hq-email";
import { type HqPermissionCheck, hqSmsRoutes } from "./routes/hq-sms";
import { type HqStaffBackend, hqStaffRoutes } from "./routes/hq-staff";
import { type MobileBackend, easWebhookRoutes, mobileRoutes } from "./routes/mobile";
import { type SignupBackend, signupRoutes } from "./routes/signup";
import { type TenantInviteBackend, hqTenantInviteRoutes } from "./routes/tenant-invite";
import { smsHookRoutes } from "./routes/sms-hook";
import { smsReportRoutes } from "./routes/sms-report";
import type { SendSms } from "./sms";
import { type SecurityBackend, createSecurity } from "./security";

export interface AppDeps {
  signup: SignupBackend | null;
  auth: AuthBackend | null;
  accounts?: AccountsBackend | null;
  /** HMAC key for temporary codes (doc §6); without it card accounts and code sign-in are off. */
  tempCodeSecret?: string;
  hqStaff?: HqStaffBackend | null;
  tenantInvites?: TenantInviteBackend | null;
  plans?: PlansBackend | null;
  hqPermission?: HqPermissionCheck | null;
  polar?: Polar | null;
  billing?: BillingBackend | null;
  hqBilling?: HqBillingBackend | null;
  bankTransfer?: BankTransferBackend | null;
  polarWebhookSecret?: string;
  lifecycle?: LifecycleBackend | null;
  updateRates?: typeof refreshRates;
  updateLists?: typeof refreshLists;
  firmApi?: FirmApiBackend | null;
  outbox?: OutboxBackend | null;
  approvalLinks?: ApprovalLinkBackend | null;
  apiUrl?: string;
  sendPush?: SendPush | null;
  cronSecret?: string;
  mobile?: MobileBackend | null;
  /** Key of the EAS webhooks (expo-signature). */
  easWebhookSecret?: string;
  /** Bearer of the publish command that reports `eas update`. */
  mobileReleaseSecret?: string;
  sendMail: SendMail | null;
  security?: SecurityBackend | null;
  sendSms: SendSms | null;
  smsHookSecret?: string;
  /** Supabase "Send Email" hook; without it Supabase sends the auth mails from its own templates. */
  emailHookSecret?: string;
  supabaseUrl?: string;
  /** Cloudflare Turnstile secret, for calls Supabase Auth does not check (mobile code resend). */
  turnstileSecret?: string;
  /** Secret path segment of the İleti Merkezi delivery-report webhook. */
  smsReportToken?: string;
  allowedOrigins: string[];
  panelUrl: string;
  hqUrl?: string;
  now?: () => number;
  /** Leaked-password check; without it (tests) every password passes. */
  breached?: (password: string) => Promise<boolean>;
  /** Tests skip the pause between bulk e-mails. */
  sleep?: (ms: number) => Promise<void>;
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const hqUrl = deps.hqUrl ?? "https://hq.motivera.app";

  app.use(
    secureHeaders({
      strictTransportSecurity: "max-age=31536000",
      // The approval link page sets its own no-referrer (token in the URL); a value here would replace it.
      referrerPolicy: false,
    }),
  );

  app.get("/health", (c) => c.json({ ok: true }));
  // The app calls the database itself, so it translates what the database says with this list.
  app.get("/v1/messages/:lang", (c) => {
    c.header("cache-control", "public, max-age=3600");
    return c.json(serverTexts(c.req.param("lang")));
  });

  // Prices for the marketing site, which reads them on its server (no CORS needed).
  app.get("/v1/plans", async (c) => {
    if (!deps.plans) return c.json({ error: "unconfigured" }, 503);
    const plans = await deps.plans.listPublic();
    c.header("cache-control", "public, max-age=60");
    return c.json({ plans });
  });

  // These answer before the per-path CORS; without the header a browser reads a network error.
  const refuse = (c: Context, error: string, status: 413 | 429) => {
    const origin = c.req.header("origin");
    if (origin && deps.allowedOrigins.includes(origin)) {
      c.header("access-control-allow-origin", origin);
      c.header("vary", "Origin");
    }
    return c.json({ error }, status);
  };
  // Uploads go to Storage, never through here, so nothing legitimate is near this size.
  app.use(
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => refuse(c, "too_large", 413),
    }),
  );
  // A ceiling per caller over everything a browser or app can reach; each route keeps its tighter one.
  // Server-to-server calls (hooks, webhooks, cron) come signed, many from one address.
  const flood = createRateLimiter(600, 60_000, deps.now);
  app.use(async (c, next) => {
    if (/^\/v1\/(hooks|webhooks|cron)\//.test(c.req.path) || c.req.method === "OPTIONS")
      return next();
    if (!flood(clientIp((n) => c.req.header(n)))) return refuse(c, "rate_limited", 429);
    return next();
  });

  const security = createSecurity(deps.security ?? null, deps.sendMail, hqUrl, deps.now);
  const sendSms = security.guardSms(deps.sendSms);

  // Browser-facing routes only; hooks are server-to-server.
  app.use(
    "/v1/signup/*",
    cors({ origin: deps.allowedOrigins, allowMethods: ["GET", "POST"], maxAge: 600 }),
  );
  app.use("/v1/signup", cors({ origin: deps.allowedOrigins, allowMethods: ["POST"], maxAge: 600 }));
  app.use("/v1/signup/*", security.gate);
  app.route("/v1/signup", signupRoutes(deps.signup, deps.panelUrl, deps.now, deps.breached));

  app.use("/v1/auth/*", cors({ origin: deps.allowedOrigins, allowMethods: ["POST"], maxAge: 600 }));
  app.use("/v1/auth/*", security.gate);
  app.route(
    "/v1/auth",
    authRoutes(
      deps.auth,
      deps.sendMail,
      deps.panelUrl,
      hqUrl,
      deps.now,
      deps.tempCodeSecret,
      sendSms,
      deps.turnstileSecret,
      deps.tenantInvites ?? null,
      deps.breached,
    ),
  );
  app.use(
    "/v1/tenants/*",
    cors({ origin: deps.allowedOrigins, allowMethods: ["GET", "POST"], maxAge: 600 }),
  );
  app.use("/v1/tenants/:slug/public", security.gate);
  app.route("/v1/tenants", tenantPublicRoutes(deps.auth, deps.now));
  app.route(
    "/v1/tenants",
    accountsRoutes(
      deps.accounts ?? null,
      deps.sendMail,
      sendSms,
      deps.panelUrl,
      deps.tempCodeSecret,
      deps.now,
      deps.sleep,
    ),
  );
  app.route("/v1/tenants", billingRoutes(deps.billing ?? null, deps.polar ?? null, deps.panelUrl));
  app.use(
    "/v1/hq/*",
    cors({ origin: deps.allowedOrigins, allowMethods: ["GET", "POST", "PUT"], maxAge: 600 }),
  );
  // Both sides of a bank transfer; after the CORS of /v1/tenants and /v1/hq.
  app.route(
    "/v1",
    bankTransferRoutes(deps.bankTransfer ?? null, deps.sendMail, deps.panelUrl, hqUrl),
  );
  app.route("/v1/hq", hqStaffRoutes(deps.hqStaff ?? null, deps.sendMail, hqUrl, deps.now));
  app.route(
    "/v1/hq",
    hqTenantInviteRoutes(
      deps.tenantInvites ?? null,
      deps.hqPermission ?? null,
      deps.auth,
      deps.sendMail,
      deps.panelUrl,
      deps.now,
    ),
  );
  app.route("/v1/hq", hqPlansRoutes(deps.plans ?? null, deps.polar ?? null));
  app.route(
    "/v1/hq",
    hqBillingRoutes(
      deps.hqBilling ?? null,
      deps.billing ?? null,
      deps.polar ?? null,
      deps.hqPermission ?? null,
    ),
  );
  app.route(
    "/v1/hq",
    hqListRoutes(
      deps.hqPermission ?? null,
      deps.lifecycle ?? null,
      deps.updateLists ?? refreshLists,
      deps.now,
      deps.cronSecret
        ? async (name) =>
            (
              await app.request(`/v1/cron/${name}`, {
                method: "POST",
                headers: { authorization: `Bearer ${deps.cronSecret}` },
              })
            ).ok
        : null,
    ),
  );
  app.route("/v1/hq", hqSmsRoutes(deps.hqPermission ?? null, sendSms, deps.now));
  app.route(
    "/v1/hq",
    hqEmailRoutes(
      deps.hqPermission ?? null,
      deps.auth,
      deps.sendMail,
      Boolean(deps.emailHookSecret),
      deps.now,
    ),
  );
  app.route(
    "/v1/webhooks/polar",
    polarWebhookRoutes(deps.polarWebhookSecret, deps.billing ?? null, deps.now),
  );
  app.route(
    "/v1/cron",
    cronRoutes(
      deps.cronSecret,
      deps.lifecycle ?? null,
      deps.sendMail,
      deps.panelUrl,
      deps.polar ?? null,
      deps.updateRates,
      sendSms,
      deps.updateLists,
    ),
  );
  app.route(
    "/v1/cron",
    outboxRoutes(
      deps.cronSecret,
      deps.outbox ?? null,
      deps.sendMail,
      sendSms,
      deps.panelUrl,
      deps.apiUrl ?? "https://api.motivera.app",
      hqUrl,
      deps.sendPush ?? null,
    ),
  );
  app.route("/firm/v1", firmApiRoutes(deps.firmApi ?? null, deps.now));
  app.route("/v1/approval", approvalLinkRoutes(deps.approvalLinks ?? null));
  app.route("/v1/mobile", mobileRoutes(deps.mobile ?? null, deps.now, deps.mobileReleaseSecret));
  app.route("/v1/webhooks/eas", easWebhookRoutes(deps.easWebhookSecret, deps.mobile ?? null));
  app.route("/v1/hooks/send-sms", smsHookRoutes(deps.smsHookSecret));
  app.route(
    "/v1/hooks/send-email",
    emailHookRoutes(
      deps.emailHookSecret,
      deps.sendMail,
      deps.panelUrl,
      hqUrl,
      deps.supabaseUrl ?? "",
    ),
  );
  app.route("/v1/hooks/iletimerkezi", smsReportRoutes(deps.smsReportToken, deps.accounts ?? null));

  return app;
}
