import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createSmsSender } from "./sms";
import { createSupabaseBackend } from "./supabase-backend";

const env = process.env;
const supabaseReady =
  env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseReady) console.warn("Supabase env vars missing: /v1/signup answers 503");

const app = createApp({
  signup: supabaseReady
    ? createSupabaseBackend(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
        env.SUPABASE_SERVICE_ROLE_KEY!,
      )
    : null,
  sendSms: createSmsSender(env.SMS_PROVIDER),
  smsHookSecret: env.SEND_SMS_HOOK_SECRET || undefined,
  allowedOrigins: (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  panelUrl: env.PANEL_URL ?? "https://panel.motivera.app",
});

serve({ fetch: app.fetch, port: Number(env.PORT ?? 3000) });
