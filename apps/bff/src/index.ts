import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createMailer } from "./mail";
import { createPolar } from "./polar";
import { createSmsSender } from "./sms";
import {
  createSupabaseAccountsBackend,
  createSupabaseAuthBackend,
  createSupabaseBackend,
  createSupabaseBillingBackend,
  createSupabaseLifecycleBackend,
  createSupabaseHqStaffBackend,
  createSupabaseMembersBackend,
  createSupabasePlansBackend,
} from "./supabase-backend";

const env = process.env;
const supabaseReady =
  env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseReady) console.warn("Supabase env vars missing: /v1/signup and /v1/auth answer 503");
if (!env.POLAR_ACCESS_TOKEN) console.warn("POLAR_ACCESS_TOKEN missing: /v1/hq/plans answers 503");
if (!env.POLAR_WEBHOOK_SECRET)
  console.warn("POLAR_WEBHOOK_SECRET missing: /v1/webhooks/polar answers 503");
if (!env.CRON_SECRET) console.warn("CRON_SECRET missing: /v1/cron/lifecycle answers 503");
if (!env.TEMP_CODE_SECRET)
  console.warn("TEMP_CODE_SECRET missing: card accounts and temporary-code sign-in answer 503");
if (!env.RESEND_API_KEY) console.warn("RESEND_API_KEY missing: login lock e-mails are not sent");

const app = createApp({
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
  members: supabaseReady
    ? createSupabaseMembersBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  hqStaff: supabaseReady
    ? createSupabaseHqStaffBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  plans: supabaseReady
    ? createSupabasePlansBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  polar: createPolar(env.POLAR_ACCESS_TOKEN, env.POLAR_SERVER),
  billing: supabaseReady
    ? createSupabaseBillingBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  polarWebhookSecret: env.POLAR_WEBHOOK_SECRET || undefined,
  lifecycle: supabaseReady
    ? createSupabaseLifecycleBackend(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!)
    : null,
  cronSecret: env.CRON_SECRET || undefined,
  accounts: supabaseReady
    ? createSupabaseAccountsBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  tempCodeSecret: env.TEMP_CODE_SECRET || undefined,
  sendMail: createMailer(env.RESEND_API_KEY),
  sendSms: createSmsSender(env.SMS_PROVIDER),
  smsHookSecret: env.SEND_SMS_HOOK_SECRET || undefined,
  allowedOrigins: (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  panelUrl: env.PANEL_URL ?? "https://panel.motivera.app",
  hqUrl: env.HQ_URL ?? "https://hq.motivera.app",
});

serve({ fetch: app.fetch, port: Number(env.PORT ?? 3000) });
