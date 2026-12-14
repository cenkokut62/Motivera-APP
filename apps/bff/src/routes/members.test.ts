import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { MembersBackend } from "./members";

const ROLE = "7b1f6c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const CARD = "2c9d4e1f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const body = { email: " Mehmet.Kaya@KayaTekstil.com.tr", roleIds: [ROLE] };

function setup(overrides: Partial<MembersBackend> = {}) {
  const backend: MembersBackend = {
    inviteContext: vi.fn(async () => ({
      tenantId: "t1",
      tenantName: "Kaya Tekstil",
      fullName: "Mehmet Kaya",
      actorId: "a1",
    })),
    findUser: vi.fn(async () => null),
    inviteUser: vi.fn(async () => ({ userId: "u2" })),
    addMember: vi.fn(async () => "added" as const),
    createInvitation: vi.fn(async () => "invited" as const),
    acceptInvitation: vi.fn(async () => ({ slug: "kaya-tekstil", result: "added" as const })),
    ...overrides,
  };
  const sendMail = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: null,
    members: backend,
    sendMail: sendMail as unknown as SendMail,
    sendSms: null,
    allowedOrigins: ["https://panel.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  return { app, backend, sendMail };
}

const post = (app: ReturnType<typeof createApp>, path: string, payload: unknown, token = "at") =>
  app.request(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
const invite = (app: ReturnType<typeof createApp>, payload: unknown = body, token = "at") =>
  post(app, `/v1/tenants/kaya-tekstil/employees/${CARD}/access`, payload, token);

describe("POST /v1/tenants/:slug/employees/:id/access", () => {
  it("invites a new address with the card's name and links the card at once", async () => {
    const { app, backend, sendMail } = setup();
    const res = await invite(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ status: "invited" });
    expect(backend.inviteContext).toHaveBeenCalledWith("at", "kaya-tekstil", CARD, [ROLE]);
    expect(backend.inviteUser).toHaveBeenCalledWith({
      email: "mehmet.kaya@kayatekstil.com.tr",
      fullName: "Mehmet Kaya",
      redirectTo: "https://panel.motivera.app/kaya-tekstil",
    });
    expect(backend.addMember).toHaveBeenCalledWith("t1", "u2", CARD, [ROLE], "a1");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("only invites an existing account: e-mails a token, stores its hash", async () => {
    const { app, backend, sendMail } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
    });
    const res = await invite(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ status: "invitation_sent" });
    expect(backend.inviteUser).not.toHaveBeenCalled();
    expect(backend.addMember).not.toHaveBeenCalled();
    const [, key, vars] = vi.mocked(sendMail).mock.calls[0] as unknown as [
      string,
      string,
      { acceptUrl: string },
    ];
    expect(key).toBe("member_invitation");
    const secret = vars.acceptUrl.split("#")[1]!;
    expect(vars.acceptUrl).toBe(`https://panel.motivera.app/kaya-tekstil/katil#${secret}`);
    expect(backend.createInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u3",
        employeeId: CARD,
        tokenHash: createHash("sha256").update(secret).digest("hex"),
      }),
    );
  });

  it("resends the invite to a pending member", async () => {
    const { app } = setup({
      findUser: vi.fn(async () => ({ id: "u2", activated: false })),
      addMember: vi.fn(async () => "already_member" as const),
    });
    const res = await invite(app);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "resent" });
  });

  it("reports a card tied to another account", async () => {
    const { app } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
      createInvitation: vi.fn(async () => "card_taken" as const),
    });
    const res = await invite(app);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "card_taken" });
  });

  it("refuses without permission, before touching any account", async () => {
    const { app, backend } = setup({ inviteContext: vi.fn(async () => null) });
    expect((await invite(app)).status).toBe(403);
    expect(backend.findUser).not.toHaveBeenCalled();
  });

  it("needs a session, a card id and at least one role", async () => {
    const { app } = setup();
    expect((await invite(app, body, "")).status).toBe(401);
    expect((await invite(app, { ...body, roleIds: [] })).status).toBe(400);
    const res = await post(app, "/v1/tenants/kaya-tekstil/employees/x/access", body);
    expect(res.status).toBe(400);
  });
});

describe("POST /v1/tenants/:slug/invitations/accept", () => {
  const token = "a".repeat(43);
  const accept = (app: ReturnType<typeof createApp>, slug = "kaya-tekstil", t = token) =>
    post(app, `/v1/tenants/${slug}/invitations/accept`, { token: t }, "");

  it("accepts by the token's hash", async () => {
    const { app, backend } = setup();
    const res = await accept(app);
    expect(res.status).toBe(200);
    expect(backend.acceptInvitation).toHaveBeenCalledWith(
      createHash("sha256").update(token).digest("hex"),
    );
  });

  it("refuses an unknown token, a malformed one or another tenant's", async () => {
    const { app } = setup({ acceptInvitation: vi.fn(async () => null) });
    expect((await accept(app)).status).toBe(404);
    expect((await accept(setup().app, "kaya-tekstil", "short")).status).toBe(404);
    expect((await accept(setup().app, "ege-gida")).status).toBe(404);
  });
});
