import { Hono } from "hono";
import type { SendMail } from "../mail";
import { verifyWebhook } from "../webhook-signature";

// Supabase Auth "Send Email" hook (https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook).
// While it is on, Supabase sends no auth mail itself: every type comes here and leaves with the text of HQ.
// Supabase waits 5 seconds in all and retries a 503 that has a retry-after header; webhook-id stays the same.
// The payload carries sign-in tokens and addresses: never log it.
const hookError = (http_code: number, message: string) => ({ error: { http_code, message } });

interface Payload {
  user?: { email?: string; new_email?: string };
  email_data?: {
    email_action_type?: string;
    token_hash?: string;
    token_hash_new?: string;
    redirect_to?: string;
  };
}

/** Pages of the panel and HQ that spend the token on a click; the same links as supabase/templates. */
const PAGES = {
  signup: { template: "auth_confirmation", path: "dogrula", type: "email" },
  recovery: { template: "auth_recovery", path: "sifre-yenile", type: "recovery" },
  invite: { template: "auth_invite", path: "davet", type: "invite" },
} as const;

export function emailHookRoutes(
  secret: string | undefined,
  sendMail: SendMail | null,
  panelUrl: string,
  hqUrl: string,
  supabaseUrl: string,
) {
  const app = new Hono();

  app.post("/", async (c) => {
    if (!secret || !sendMail) return c.json(hookError(503, "Hook is not configured"), 503);
    const raw = await c.req.text();
    const id = c.req.header("webhook-id");
    const ok = verifyWebhook(
      secret,
      {
        id,
        timestamp: c.req.header("webhook-timestamp"),
        signature: c.req.header("webhook-signature"),
      },
      raw,
    );
    if (!ok) return c.json(hookError(401, "Invalid signature"), 401);

    const { user, email_data: data } = JSON.parse(raw) as Payload;
    const type = data?.email_action_type ?? "";
    const email = user?.email;
    const bad = () => {
      console.error("email_hook_incomplete", type);
      return c.json(hookError(400, "Incomplete payload"), 400);
    };
    const mails: Promise<void>[] = [];

    if (Object.hasOwn(PAGES, type)) {
      if (!email || !data?.token_hash) return bad();
      const page = PAGES[type as keyof typeof PAGES];
      // Supabase has checked redirect_to against its list of allowed addresses.
      const base = data.redirect_to || (type === "invite" ? hqUrl : panelUrl);
      const query = new URLSearchParams({ token_hash: data.token_hash, type: page.type });
      const actionUrl = `${base.replace(/\/+$/, "")}/${page.path}?${query}`;
      mails.push(sendMail(email, page.template, { actionUrl }, { idempotencyKey: `${id}` }));
    } else if (type === "email_change") {
      const newEmail = user?.new_email;
      if (!newEmail || !data?.token_hash) return bad();
      const confirm = (to: string, hash: string, part: string) => {
        const query = new URLSearchParams({
          token: hash,
          type: "email_change",
          redirect_to: data.redirect_to || panelUrl,
        });
        const actionUrl = `${supabaseUrl}/auth/v1/verify?${query}`;
        return sendMail(
          to,
          "auth_email_change",
          { newEmail, actionUrl },
          { idempotencyKey: `${id}-${part}`, localeOf: email },
        );
      };
      // The names are reversed on purpose (Supabase docs): token_hash belongs to the new address and
      // token_hash_new to the current one; the second is empty when only the new address confirms.
      mails.push(confirm(newEmail, data.token_hash, "new"));
      if (email && data.token_hash_new) mails.push(confirm(email, data.token_hash_new, "current"));
    } else if (type === "password_changed_notification") {
      if (!email) return bad();
      mails.push(sendMail(email, "auth_password_changed", { email }, { idempotencyKey: `${id}` }));
    } else if (type.endsWith("_notification")) {
      // Off in supabase/config.jsonc. The change itself is done, so do not fail it.
      console.warn("email_hook_ignored", type);
      return c.json({});
    } else {
      // magiclink, email, reauthentication: no product flow signs in with a mailed code.
      console.warn("email_hook_refused", type);
      return c.json(hookError(403, "Bu işlem e-posta ile yapılamaz."), 403);
    }

    try {
      await Promise.all(mails);
    } catch (err) {
      console.error("email_hook_failed", type, (err as Error).message);
      return c.json(hookError(503, "E-posta gönderilemedi, tekrar deneyin."), 503, {
        "retry-after": "2",
      });
    }
    return c.json({});
  });

  return app;
}
