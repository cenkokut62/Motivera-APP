import { serve } from "@hono/node-server";
import { breachedPassword } from "./breached";
import { createApp } from "./app";
import { startErrorTracking } from "./error-tracking";
import { createPusher } from "./push";
import { createMailer } from "./mail";
import { createPolar } from "./polar";
import { createSmsSender } from "./sms";
import {
  createSupabaseLocaleLoader,
  createSupabaseAccountsBackend,
  createSupabaseAuthBackend,
  createSupabaseBackend,
  createSupabaseBillingBackend,
  createSupabaseFirmApiBackend,
  createSupabaseSecurityBackend,
  createSupabaseLifecycleBackend,
  createSupabaseApprovalLinkBackend,
  createSupabaseOutboxBackend,
  createSupabaseMobileBackend,
  createSupabaseHqStaffBackend,
  createSupabaseHqBillingBackend,
  createSupabaseBankTransferBackend,
  createSupabaseHqPermissionCheck,
  createSupabasePlansBackend,
  createSupabaseTemplateLoader,
  createSupabaseTenantInviteBackend,
} from "./supabase-backend";

const env = process.env;
startErrorTracking(env.SENTRY_DSN);
const supabaseReady =
  env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseReady) console.warn("Supabase env vars missing: /v1/signup and /v1/auth answer 503");
if (!env.POLAR_ACCESS_TOKEN) console.warn("POLAR_ACCESS_TOKEN missing: /v1/hq/plans answers 503");
if (!env.POLAR_WEBHOOK_SECRET)
  console.warn("POLAR_WEBHOOK_SECRET missing: /v1/webhooks/polar answers 503");
if (!env.EAS_WEBHOOK_SECRET)
  console.warn("EAS_WEBHOOK_SECRET missing: /v1/webhooks/eas answers 503");
if (!env.MOBILE_RELEASE_SECRET)
  console.warn("MOBILE_RELEASE_SECRET missing: /v1/mobile/releases answers 503");
if (!env.CRON_SECRET) console.warn("CRON_SECRET missing: /v1/cron/lifecycle answers 503");
if (!env.TEMP_CODE_SECRET)
  console.warn("TEMP_CODE_SECRET missing: card accounts and temporary-code sign-in answer 503");
if (!env.RESEND_API_KEY) console.warn("RESEND_API_KEY missing: login lock e-mails are not sent");

const app = createApp({
  breached: (password) => breachedPassword(password),
  signup: supabaseReady
    ? createSupabaseBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  auth: supabaseReady
    ? createSupabaseAuthBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  firmApi: supabaseReady
    ? createSupabaseFirmApiBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  hqStaff: supabaseReady
    ? createSupabaseHqStaffBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  tenantInvites: supabaseReady
    ? createSupabaseTenantInviteBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  plans: supabaseReady
    ? createSupabasePlansBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  hqPermission: supabaseReady
    ? createSupabaseHqPermissionCheck(env.SUPABASE_URL!, env.SUPABASE_PUBLISHABLE_KEY!)
    : null,
  polar: createPolar(env.POLAR_ACCESS_TOKEN, env.POLAR_SERVER),
  billing: supabaseReady
    ? createSupabaseBillingBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  bankTransfer: supabaseReady
    ? createSupabaseBankTransferBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  hqBilling: supabaseReady
    ? createSupabaseHqBillingBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  polarWebhookSecret: env.POLAR_WEBHOOK_SECRET || undefined,
  outbox: supabaseReady
    ? createSupabaseOutboxBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  approvalLinks: supabaseReady
    ? createSupabaseApprovalLinkBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  apiUrl: env.API_URL ?? "https://api.motivera.app",
  lifecycle: supabaseReady
    ? createSupabaseLifecycleBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  cronSecret: env.CRON_SECRET || undefined,
  mobile: supabaseReady
    ? createSupabaseMobileBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  easWebhookSecret: env.EAS_WEBHOOK_SECRET || undefined,
  mobileReleaseSecret: env.MOBILE_RELEASE_SECRET || undefined,
  accounts: supabaseReady
    ? createSupabaseAccountsBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  tempCodeSecret: env.TEMP_CODE_SECRET || undefined,
  sendMail: createMailer(
    env.RESEND_API_KEY,
    supabaseReady
      ? createSupabaseTemplateLoader(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
      : async () => null,
    supabaseReady
      ? createSupabaseLocaleLoader(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
      : undefined,
  ),
  supabaseUrl: env.SUPABASE_URL,
  emailHookSecret: env.SEND_EMAIL_HOOK_SECRET || undefined,
  sendSms: createSmsSender(env),
  security: supabaseReady
    ? createSupabaseSecurityBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  sendPush: createPusher(env.EXPO_ACCESS_TOKEN || undefined),
  smsHookSecret: env.SEND_SMS_HOOK_SECRET || undefined,
  turnstileSecret: env.TURNSTILE_SECRET_KEY || undefined,
  smsReportToken: env.ILETIMERKEZI_WEBHOOK_TOKEN || undefined,
  allowedOrigins: (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  panelUrl: env.PANEL_URL ?? "https://panel.motivera.app",
  hqUrl: env.HQ_URL ?? "https://hq.motivera.app",
});

serve({ fetch: app.fetch, port: Number(env.PORT ?? 3000) });
