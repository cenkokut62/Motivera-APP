import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { MembersBackend } from "./members";

const ROLE = "7b1f6c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const body = { email: " Mehmet.Kaya@KayaTekstil.com.tr", fullName: "Mehmet Kaya", roleIds: [ROLE] };

function setup(overrides: Partial<MembersBackend> = {}) {
  const backend: MembersBackend = {
    inviteContext: vi.fn(async () => ({
      tenantId: "t1",
      tenantName: "Kaya Tekstil",
      actorId: "a1",
    })),
    findUser: vi.fn(async () => null),
    inviteUser: vi.fn(async () => ({ userId: "u2" })),
    addMember: vi.fn(async () => true),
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

const invite = (app: ReturnType<typeof createApp>, payload: unknown = body, token = "at") =>
  app.request("/v1/tenants/kaya-tekstil/invitations", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

describe("POST /v1/tenants/:slug/invitations", () => {
  it("invites a new address with the panel as redirect and grants the roles", async () => {
    const { app, backend, sendMail } = setup();
    const res = await invite(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ status: "invited" });
    expect(backend.inviteContext).toHaveBeenCalledWith("at", "kaya-tekstil", [ROLE]);
    expect(backend.inviteUser).toHaveBeenCalledWith({
      email: "mehmet.kaya@kayatekstil.com.tr",
      fullName: "Mehmet Kaya",
      redirectTo: "https://panel.motivera.app/kaya-tekstil",
    });
    expect(backend.addMember).toHaveBeenCalledWith("t1", "u2", [ROLE], "a1");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("adds an active account without a new invite and tells them by e-mail", async () => {
    const { app, backend, sendMail } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
    });
    const res = await invite(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ status: "added" });
    expect(backend.inviteUser).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledWith("mehmet.kaya@kayatekstil.com.tr", "member_added", {
      tenantName: "Kaya Tekstil",
      loginUrl: "https://panel.motivera.app/kaya-tekstil/giris",
    });
  });

  it("resends the invite to a pending member", async () => {
    const { app } = setup({
      findUser: vi.fn(async () => ({ id: "u2", activated: false })),
      addMember: vi.fn(async () => false),
    });
    const res = await invite(app);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "resent" });
  });

  it("refuses an active member twice", async () => {
    const { app } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
      addMember: vi.fn(async () => false),
    });
    expect((await invite(app)).status).toBe(409);
  });

  it("refuses without permission, before touching any account", async () => {
    const { app, backend } = setup({ inviteContext: vi.fn(async () => null) });
    expect((await invite(app)).status).toBe(403);
    expect(backend.findUser).not.toHaveBeenCalled();
  });

  it("needs a session and a valid body", async () => {
    const { app } = setup();
    expect((await invite(app, body, "")).status).toBe(401);
    const res = await invite(app, { ...body, roleIds: ["x"] });
    expect(res.status).toBe(400);
  });
});
