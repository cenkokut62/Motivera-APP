import { inviteSchema } from "@motivera/shared";
import { Hono } from "hono";
import { clientIp } from "../client-ip";
import type { SendMail } from "../mail";
import { createRateLimiter } from "../rate-limit";
export interface HqStaffBackend {
  findUser(email: string): Promise<{ id: string; activated: boolean } | null>;
  /** Sends the Supabase invite e-mail; for an unconfirmed address it sends it again. */
  inviteUser(input: {
    email: string;
    fullName: string;
    redirectTo: string;
  }): Promise<{ userId: string } | { error: "rate_limited" | "email_exists" }>;
  /** The inviter's user id when the bearer holds hq.staff.manage (2FA session) and may grant every role. */
  inviterId(accessToken: string, roleIds: string[]): Promise<string | null>;
  /** False when the user is already HQ staff. */
  addStaff(userId: string, roleIds: string[], actorId: string): Promise<boolean>;
  /** The role ids of an HQ staff member; null when the user is not one. */
  staffRoleIds(userId: string): Promise<string[] | null>;
  /** Removes the person's authenticator apps and records who did it; the next sign-in sets up a new one. */
  resetSecondFactor(userId: string, actorId: string): Promise<void>;
}

/** POST /v1/hq/staff/invitations (bearer: the inviter's HQ session). */
export function hqStaffRoutes(
  backend: HqStaffBackend | null,
  sendMail: SendMail | null,
  hqUrl: string,
  now?: () => number,
) {
  const app = new Hono();
  const limit = createRateLimiter(60, 60 * 60 * 1000, now);

  app.post("/staff/invitations", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    const parsed = inviteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
      return c.json({ error: "validation", fields }, 400);
    }
    const { email, fullName, roleIds } = parsed.data;

    const actorId = await backend.inviterId(token, roleIds);
    if (!actorId) return c.json({ error: "forbidden" }, 403);

    const existing = await backend.findUser(email);
    let userId = existing?.id;
    let invited = false;
    if (!existing?.activated) {
      const r = await backend.inviteUser({ email, fullName, redirectTo: hqUrl });
      if ("userId" in r) {
        userId = r.userId;
        invited = true;
      } else if (r.error === "rate_limited") return c.json({ error: "rate_limited" }, 429);
    }
    if (!userId) throw new Error("hq invite: no user id");

    const added = await backend.addStaff(userId, roleIds, actorId);
    if (!added)
      return invited ? c.json({ status: "resent" }) : c.json({ error: "already_member" }, 409);

    if (!invited && sendMail)
      void sendMail(email, "hq_staff_added", { loginUrl: `${hqUrl}/giris` }).catch((err: Error) =>
        console.error("hq invite: e-mail failed", err.message),
      );
    return c.json({ status: invited ? "invited" : "added" }, 201);
  });

  // A lost phone. Never for oneself, and only by someone who could grant every role the person holds.
  app.post("/staff/:userId/two-factor-reset", async (c) => {
    if (!backend) return c.json({ error: "unavailable" }, 503);
    if (!limit(clientIp((n) => c.req.header(n)))) return c.json({ error: "rate_limited" }, 429);
    const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    const userId = c.req.param("userId");
    const roleIds = await backend.staffRoleIds(userId);
    if (!roleIds) return c.json({ error: "not_found" }, 404);
    const actorId = await backend.inviterId(token, roleIds);
    if (!actorId || actorId === userId) return c.json({ error: "forbidden" }, 403);
    await backend.resetSecondFactor(userId, actorId);
    return c.json({ status: "reset" });
  });

  return app;
}
