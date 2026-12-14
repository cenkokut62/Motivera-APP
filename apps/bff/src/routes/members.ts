import { createHash, randomBytes } from "node:crypto";
import { acceptInviteSchema, cardInviteSchema, tenantSlugSchema } from "@motivera/shared";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";

export interface InviteContext {
  tenantId: string;
  tenantName: string;
  /** Name on the card; the Supabase invite carries it. */
  fullName: string;
  actorId: string;
}

/** Why a person could not join with a card, or "added". */
export type JoinResult = "added" | "already_member" | "card_left" | "card_taken" | "user_has_card";

export interface MembersBackend {
  /**
   * Null unless the bearer holds members.invite in this tenant, may grant every role, one role
   * holds panel.access, and the card is in the tenant and has not left.
   */
  inviteContext(
    accessToken: string,
    slug: string,
    employeeId: string,
    roleIds: string[],
  ): Promise<InviteContext | null>;
  findUser(email: string): Promise<{ id: string; activated: boolean } | null>;
  /** Sends the Supabase invite e-mail; for an unconfirmed address it sends it again. */
  inviteUser(input: {
    email: string;
    fullName: string;
    redirectTo: string;
  }): Promise<{ userId: string } | { error: "rate_limited" | "email_exists" }>;
  /** New address: member, card link and roles at once. */
  addMember(
    tenantId: string,
    userId: string,
    employeeId: string,
    roleIds: string[],
    actorId: string,
  ): Promise<JoinResult>;
  /** Existing account: stores the invitation (token hash only). */
  createInvitation(input: {
    tenantId: string;
    userId: string;
    employeeId: string;
    roleIds: string[];
    actorId: string;
    email: string;
    tokenHash: string;
  }): Promise<Exclude<JoinResult, "added"> | "invited">;
  /** Null when the token is unknown, used or expired. */
  acceptInvitation(tokenHash: string): Promise<{ slug: string; result: JoinResult } | null>;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /v1/tenants/:slug/employees/:employeeId/access (bearer: the inviter's panel session) and
 * POST /v1/tenants/:slug/invitations/accept (no session: the e-mailed token proves the address).
 */
export function membersRoutes(
  backend: MembersBackend | null,
  sendMail: SendMail | null,
  panelUrl: string,
  now?: () => number,
) {
  const app = new Hono();
  const limit = createRateLimiter(60, 60 * 60 * 1000, now);
  const acceptLimit = createRateLimiter(20, 60 * 60 * 1000, now);

  app.post("/:slug/employees/:employeeId/access", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    const slug = tenantSlugSchema.safeParse(c.req.param("slug"));
    const employeeId = c.req.param("employeeId");
    const parsed = cardInviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!slug.success || !UUID.test(employeeId) || !parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error?.issues ?? [])
        fields[String(issue.path[0])] ??= issue.message;
      return c.json({ error: "validation", fields }, 400);
    }
    const { email, roleIds } = parsed.data;

    const ctx = await backend.inviteContext(token, slug.data, employeeId, roleIds);
    if (!ctx) return c.json({ error: "forbidden" }, 403);

    const existing = await backend.findUser(email);
    // An account that signed in before (maybe in another tenant) joins only after it accepts (doc §6).
    if (existing?.activated) {
      const secret = randomBytes(32).toString("base64url");
      const result = await backend.createInvitation({
        tenantId: ctx.tenantId,
        userId: existing.id,
        employeeId,
        roleIds,
        actorId: ctx.actorId,
        email,
        tokenHash: hash(secret),
      });
      if (result !== "invited") return c.json({ error: result }, 409);
      if (!sendMail) return c.json({ error: "unavailable" }, 503);
      try {
        await sendMail(email, "member_invitation", {
          tenantName: ctx.tenantName,
          // In the fragment: never reaches a server log.
          acceptUrl: `${panelUrl}/${slug.data}/katil#${secret}`,
        });
      } catch (err) {
        console.error("invite: member_invitation e-mail failed", (err as Error).message);
        return c.json({ error: "mail_failed" }, 502);
      }
      return c.json({ status: "invitation_sent" }, 201);
    }

    const r = await backend.inviteUser({
      email,
      fullName: ctx.fullName,
      redirectTo: `${panelUrl}/${slug.data}`,
    });
    if ("error" in r && r.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    // email_exists: confirmed address without a password yet; it joins like a new one.
    const userId = "userId" in r ? r.userId : existing?.id;
    if (!userId) throw new Error("invite: no user id");
    const result = await backend.addMember(ctx.tenantId, userId, employeeId, roleIds, ctx.actorId);
    if (result === "added") return c.json({ status: "invited" }, 201);
    // A pending member gets the invite again: that is the "resend" path.
    if (result === "already_member" && "userId" in r) return c.json({ status: "resent" });
    return c.json({ error: result }, 409);
  });

  app.post("/:slug/invitations/accept", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!acceptLimit(clientIp((n) => c.req.header(n))))
      return c.json({ error: "rate_limited" }, 429);
    const parsed = acceptInviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid" }, 404);
    const accepted = await backend.acceptInvitation(hash(parsed.data.token));
    if (!accepted || accepted.slug !== c.req.param("slug"))
      return c.json({ error: "invalid" }, 404);
    // Already a member: the link did its job.
    if (accepted.result === "added" || accepted.result === "already_member")
      return c.json({ status: "accepted" });
    return c.json({ error: accepted.result }, 409);
  });

  return app;
}
