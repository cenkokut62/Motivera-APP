import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { HqStaffBackend } from "./hq-staff";

const ROLE = "7b1f6c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const body = { email: "Zeynep.Arslan@Motivera.app", fullName: "Zeynep Arslan", roleIds: [ROLE] };

function setup(overrides: Partial<HqStaffBackend> = {}) {
  const backend: HqStaffBackend = {
    inviterId: vi.fn(async () => "a1"),
    findUser: vi.fn(async () => null),
    inviteUser: vi.fn(async () => ({ userId: "u2" })),
    addStaff: vi.fn(async () => true),
    staffRoleIds: vi.fn(async () => [ROLE]),
    resetSecondFactor: vi.fn(async () => {}),
    ...overrides,
  };
  const sendMail = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: null,
    hqStaff: backend,
    sendMail: sendMail as unknown as SendMail,
    sendSms: null,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  return { app, backend, sendMail };
}

const invite = (app: ReturnType<typeof createApp>, token = "at") =>
  app.request("/v1/hq/staff/invitations", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe("POST /v1/hq/staff/invitations", () => {
  it("invites a new address back to the HQ app and grants the roles", async () => {
    const { app, backend } = setup();
    const res = await invite(app);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ status: "invited" });
    expect(backend.inviterId).toHaveBeenCalledWith("at", [ROLE]);
    expect(backend.inviteUser).toHaveBeenCalledWith({
      email: "zeynep.arslan@motivera.app",
      fullName: "Zeynep Arslan",
      redirectTo: "https://hq.motivera.app",
    });
    expect(backend.addStaff).toHaveBeenCalledWith("u2", [ROLE], "a1");
  });

  it("adds an existing account and tells them by e-mail", async () => {
    const { app, backend, sendMail } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
    });
    const res = await invite(app);
    expect(await res.json()).toEqual({ status: "added" });
    expect(backend.inviteUser).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledWith("zeynep.arslan@motivera.app", "hq_staff_added", {
      loginUrl: "https://hq.motivera.app/giris",
    });
  });

  it("refuses without a token or without hq.staff.manage", async () => {
    expect((await invite(setup().app, "")).status).toBe(401);
    const { app, backend } = setup({ inviterId: vi.fn(async () => null) });
    expect((await invite(app)).status).toBe(403);
    expect(backend.addStaff).not.toHaveBeenCalled();
  });

  it("reports existing staff", async () => {
    const { app } = setup({
      findUser: vi.fn(async () => ({ id: "u3", activated: true })),
      addStaff: vi.fn(async () => false),
    });
    expect((await invite(app)).status).toBe(409);
  });
});

describe("POST /v1/hq/staff/:userId/two-factor-reset", () => {
  const reset = (app: ReturnType<typeof createApp>, id: string) =>
    app.request(`/v1/hq/staff/${id}/two-factor-reset`, {
      method: "POST",
      headers: { authorization: "Bearer at" },
    });

  it("resets a colleague the caller may manage", async () => {
    const { app, backend } = setup();
    expect((await reset(app, "u9")).status).toBe(200);
    expect(backend.inviterId).toHaveBeenCalledWith("at", [ROLE]);
    expect(backend.resetSecondFactor).toHaveBeenCalledWith("u9", "a1");
  });

  it("refuses oneself, someone outside HQ and a caller without the right", async () => {
    const self = setup();
    expect((await reset(self.app, "a1")).status).toBe(403);
    expect(self.backend.resetSecondFactor).not.toHaveBeenCalled();
    const outsider = setup({ staffRoleIds: vi.fn(async () => null) });
    expect((await reset(outsider.app, "u9")).status).toBe(404);
    const weak = setup({ inviterId: vi.fn(async () => null) });
    expect((await reset(weak.app, "u9")).status).toBe(403);
    expect(weak.backend.resetSecondFactor).not.toHaveBeenCalled();
  });
});
