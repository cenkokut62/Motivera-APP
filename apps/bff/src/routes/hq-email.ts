import {
  EMAIL_MAX,
  EMAIL_TEMPLATES,
  type EmailTemplateKey,
  type EmailVars,
  emailExamples,
  emailProblems,
  firmHtmlProblems,
  FIRM_MAIL_FIELDS,
  FIRM_MAIL_MAX,
  firmMailError,
  firmMailHtml,
  firmMailText,
} from "@motivera/shared";
import { Hono } from "hono";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";
import type { AuthBackend } from "./auth";
import type { HqPermissionCheck } from "./hq-sms";

/**
 * System e-mail texts (bearer: HQ session with hq.email_templates.edit). The texts are saved through the database.
 * GET  /v1/hq/email-templates       is the Supabase hook set up, i.e. do the auth_* texts count
 * POST /v1/hq/email-templates/test  {key, subject, html, text}: the draft with sample values, to the caller only
 * POST /v1/hq/email-templates/firm-test  {subject, body, html | null}: the same for a mail to firm owners
 */
export function hqEmailRoutes(
  can: HqPermissionCheck | null,
  auth: Pick<AuthBackend, "sessionUser"> | null,
  sendMail: SendMail | null,
  hookReady: boolean,
  now?: () => number,
) {
  const app = new Hono();
  const limit = createRateLimiter(20, 60 * 60 * 1000, now);

  const check = async (header: string | undefined) => {
    const token = header?.match(/^Bearer (.+)$/)?.[1];
    if (!can || !auth) return { status: 503, error: "unavailable" } as const;
    if (!token) return { status: 401, error: "unauthorized" } as const;
    if (!(await can(token, "hq.email_templates.edit")))
      return { status: 403, error: "forbidden" } as const;
    return { token, auth };
  };

  app.get("/email-templates", async (c) => {
    const caller = await check(c.req.header("authorization"));
    if ("error" in caller) return c.json({ error: caller.error }, caller.status);
    return c.json({ hookReady });
  });

  app.post("/email-templates/test", async (c) => {
    const caller = await check(c.req.header("authorization"));
    if ("error" in caller) return c.json({ error: caller.error }, caller.status);
    if (!sendMail) return c.json({ error: "mail_off" }, 503);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const { key, subject, html, text } = body ?? {};
    if (
      typeof key !== "string" ||
      !Object.hasOwn(EMAIL_TEMPLATES, key) ||
      typeof subject !== "string" ||
      typeof html !== "string" ||
      typeof text !== "string" ||
      emailProblems(key as EmailTemplateKey, { subject, html, text }).length
    )
      return c.json({ error: "validation" }, 400);

    const me = await caller.auth.sessionUser(caller.token);
    if (!me?.email) return c.json({ error: "no_email" }, 409);
    if (!limit(me.userId)) return c.json({ error: "rate_limited" }, 429);
    try {
      const template = key as EmailTemplateKey;
      await sendMail(me.email, template, emailExamples(template) as EmailVars<typeof template>, {
        // A subject at the limit goes without the mark.
        content: {
          subject: subject.length + 8 > EMAIL_MAX.subject ? subject : `Deneme: ${subject}`,
          html,
          text,
        },
      });
    } catch (err) {
      console.error("hq_test_email_failed", (err as Error).message);
      return c.json({ error: "send_failed" }, 502);
    }
    return c.json({ ok: true, to: me.email });
  });

  app.post("/email-templates/firm-test", async (c) => {
    const caller = await check(c.req.header("authorization"));
    if ("error" in caller) return c.json({ error: caller.error }, caller.status);
    if (!sendMail) return c.json({ error: "mail_off" }, 503);
    const draft = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const { subject, body, html } = draft ?? {};
    if (
      typeof subject !== "string" ||
      typeof body !== "string" ||
      (html !== null && typeof html !== "string") ||
      subject.length > FIRM_MAIL_MAX.subject ||
      /[\r\n]/.test(subject) ||
      body.length > FIRM_MAIL_MAX.body ||
      firmMailError(subject, "empty") ||
      firmMailError(body, "empty") ||
      (html !== null && firmHtmlProblems(html).length)
    )
      return c.json({ error: "validation" }, 400);

    const me = await caller.auth.sessionUser(caller.token);
    if (!me?.email) return c.json({ error: "no_email" }, 409);
    if (!limit(me.userId)) return c.json({ error: "rate_limited" }, 429);
    const vars = {
      subject: firmMailText(subject),
      body: firmMailText(body),
      panelUrl: emailExamples("firm_message").panelUrl!,
    };
    const name = FIRM_MAIL_FIELDS["{{ad}}"]!.sample;
    const firm = FIRM_MAIL_FIELDS["{{firma}}"]!.sample;
    try {
      await sendMail(
        me.email,
        "firm_message",
        { ...vars, subject: `Deneme: ${vars.subject}` },
        html === null ? {} : { html: firmMailHtml(html, { ...vars, name, firm }) },
      );
    } catch (err) {
      console.error("hq_test_email_failed", (err as Error).message);
      return c.json({ error: "send_failed" }, 502);
    }
    return c.json({ ok: true, to: me.email });
  });

  return app;
}
