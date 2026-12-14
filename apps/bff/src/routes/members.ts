import { inviteSchema, tenantSlugSchema } from "@motivera/shared";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";

export interface InviteContext {
  tenantId: string;
  tenantName: string;
  actorId: string;
}

export interface MembersBackend {
  /** Null unless the bearer holds members.invite in this tenant and may grant every role. */
  inviteContext(
    accessToken: string,
    slug: string,
    roleIds: string[],
  ): Promise<InviteContext | null>;
  findUser(email: string): Promise<{ id: string; activated: boolean } | null>;
  /** Sends the Supabase invite e-mail; for an unconfirmed address it sends it again. */
  inviteUser(input: {
    email: string;
    fullName: string;
    redirectTo: string;
  }): Promise<{ userId: string } | { error: "rate_limited" | "email_exists" }>;
  /** False when the user is already a member. */
  addMember(tenantId: string, userId: string, roleIds: string[], actorId: string): Promise<boolean>;
}

/** POST /v1/tenants/:slug/invitations (bearer: the inviter's panel session). */
export function membersRoutes(
  backend: MembersBackend | null,
  sendMail: SendMail | null,
  panelUrl: string,
  now?: () => number,
) {
  const app = new Hono();
  const limit = createRateLimiter(60, 60 * 60 * 1000, now);

  app.post("/:slug/invitations", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    const slug = tenantSlugSchema.safeParse(c.req.param("slug"));
    const parsed = inviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!slug.success || !parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error?.issues ?? [])
        fields[String(issue.path[0])] ??= issue.message;
      return c.json({ error: "validation", fields }, 400);
    }
    const { email, fullName, roleIds } = parsed.data;

    const ctx = await backend.inviteContext(token, slug.data, roleIds);
    if (!ctx) return c.json({ error: "forbidden" }, 403);

    const existing = await backend.findUser(email);
    let userId = existing?.id;
    let invited = false;
    if (!existing?.activated) {
      const r = await backend.inviteUser({
        email,
        fullName,
        redirectTo: `${panelUrl}/${slug.data}`,
      });
      if ("userId" in r) {
        userId = r.userId;
        invited = true;
      } else if (r.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
      // email_exists: confirmed address without a password yet; it is added like an active account.
    }
    if (!userId) throw new Error("invite: no user id");

    const added = await backend.addMember(ctx.tenantId, userId, roleIds, ctx.actorId);
    // A pending member gets the invite again: that is the "resend" path.
    if (!added)
      return invited ? c.json({ status: "resent" }) : c.json({ error: "already_member" }, 409);

    if (!invited && sendMail)
      void sendMail(email, "member_added", {
        tenantName: ctx.tenantName,
        loginUrl: `${panelUrl}/${slug.data}/giris`,
      }).catch((err: Error) => console.error("invite: member_added e-mail failed", err.message));
    return c.json({ status: invited ? "invited" : "added" }, 201);
  });

  return app;
}
