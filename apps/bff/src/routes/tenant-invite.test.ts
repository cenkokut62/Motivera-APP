import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import { sha256 } from "../temp-code";
import type { AuthBackend } from "./auth";
import type { TenantInviteBackend } from "./tenant-invite";

const TOKEN = "t".repeat(43);
const ID = "7b1f6c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e";
const invite = {
  companyName: "Kaya Tekstil",
  slug: "kaya-tekstil",
  ownerName: "Selin Kaya",
  ownerEmail: "selin@kayatekstil.com.tr",
  hasAccount: false,
  hasPhone: false,
};
const owner = {
  token: TOKEN,
  fullName: "Selin Kaya",
  phone: "0532 123 45 67",
  password: "Guvenli12345",
  employeeRange: "11-50",
  sector: "textile",
  title: "owner",
  acceptTerms: true,
  marketingConsent: false,
  turnstileToken: "ts",
};

function setup({
  backend: b = {},
  auth: a = {},
  can = true,
  mail = vi.fn(async () => undefined),
}: {
  backend?: Partial<TenantInviteBackend>;
  auth?: Partial<AuthBackend>;
  can?: boolean;
  mail?: ReturnType<typeof vi.fn>;
} = {}) {
  const backend = {
    conflicts: vi.fn(async () => []),
    create: vi.fn(async () => ({ id: ID })),
    renew: vi.fn(async () => invite),
    find: vi.fn(async (hash: string) => (hash === sha256(TOKEN) ? invite : null)),
    createUser: vi.fn(async () => ({ userId: "u1" })),
    accept: vi.fn(async () => "kaya-tekstil"),
    deleteUser: vi.fn(async () => undefined),
    ...b,
  } satisfies TenantInviteBackend;
  const auth = {
    sessionUser: vi.fn(async () => ({ userId: "hq1", email: "hq@motivera.app", phone: null })),
    lockedUntil: vi.fn(async () => null),
    recordSuccess: vi.fn(async () => undefined),
    recordFailure: vi.fn(async () => ({ lockedUntil: null, notify: false })),
    signIn: vi.fn(async () => ({ userId: "u1", accessToken: "at", refreshToken: "rt" })),
    ...a,
  };
  const app = createApp({
    signup: null,
    auth: auth as unknown as AuthBackend,
    tenantInvites: backend,
    hqPermission: vi.fn(async (_t: string, key: string) => can && key === "hq.tenants.manage"),
    sendMail: mail as unknown as SendMail,
    sendSms: null,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  const post = (path: string, body: unknown, token?: string) =>
    app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  return { backend, auth, mail, post };
}

describe("HQ invites a firm", () => {
  const body = {
    companyName: "Kaya Tekstil",
    slug: "kaya-tekstil",
    ownerName: "Selin Kaya",
    ownerEmail: "Selin@KayaTekstil.com.tr",
  };

  it("mails the link and stores only its hash", async () => {
    const { backend, mail, post } = setup();
    const res = await post("/v1/hq/tenant-invites", body, "at");
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ sent: true });
    const [to, key, vars] = mail.mock.calls[0] as unknown as [
      string,
      string,
      { inviteUrl: string },
    ];
    expect([to, key]).toEqual(["selin@kayatekstil.com.tr", "tenant_invite"]);
    const token = vars.inviteUrl.replace("https://panel.motivera.app/davet#", "");
    expect(token).toHaveLength(43);
    expect(backend.create).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "hq1", tokenHash: sha256(token) }),
    );
  });

  it("needs a session and hq.tenants.manage", async () => {
    expect((await setup().post("/v1/hq/tenant-invites", body)).status).toBe(401);
    const { backend, post } = setup({ can: false });
    expect((await post("/v1/hq/tenant-invites", body, "at")).status).toBe(403);
    expect((await post(`/v1/hq/tenant-invites/${ID}/resend`, {}, "at")).status).toBe(403);
    expect(backend.create).not.toHaveBeenCalled();
    expect(backend.renew).not.toHaveBeenCalled();
  });

  it("names the field that is taken", async () => {
    const taken = setup({ backend: { conflicts: vi.fn(async () => ["slug", "email_domain"]) } });
    const res = await taken.post("/v1/hq/tenant-invites", body, "at");
    expect(res.status).toBe(409);
    expect(Object.keys(((await res.json()) as { fields: object }).fields)).toEqual([
      "slug",
      "ownerEmail",
    ]);
    expect(taken.backend.create).not.toHaveBeenCalled();
    const invited = setup({
      backend: { create: vi.fn(async () => ({ error: "invited" as const })) },
    });
    expect((await invited.post("/v1/hq/tenant-invites", body, "at")).status).toBe(409);
    expect(invited.mail).not.toHaveBeenCalled();
  });

  it("says when the mail did not leave, and sends a new link", async () => {
    const mail = vi.fn(async () => {
      throw new Error("down");
    });
    const failed = await setup({ mail }).post("/v1/hq/tenant-invites", body, "at");
    expect(await failed.json()).toEqual({ sent: false });

    const { backend, post } = setup();
    expect(await (await post(`/v1/hq/tenant-invites/${ID}/resend`, {}, "at")).json()).toEqual({
      sent: true,
    });
    expect(backend.renew).toHaveBeenCalledWith("hq1", ID, expect.stringMatching(/^[0-9a-f]{64}$/));
    const gone = setup({ backend: { renew: vi.fn(async () => null) } });
    expect((await gone.post(`/v1/hq/tenant-invites/${ID}/resend`, {}, "at")).status).toBe(404);
  });
});

describe("the owner accepts", () => {
  const path = "/v1/auth/tenant-invite/accept";

  it("shows the invite only for its link", async () => {
    const { post } = setup();
    expect(await (await post("/v1/auth/tenant-invite", { token: TOKEN })).json()).toEqual(invite);
    expect((await post("/v1/auth/tenant-invite", { token: "x" })).status).toBe(404);
    expect((await post("/v1/auth/tenant-invite", {})).status).toBe(404);
  });

  it("opens the account of the invited address, then the firm, and signs in", async () => {
    const { backend, post } = setup();
    const res = await post(path, { ...owner, email: "someone@else.com", ownerEmail: "x@y.com" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      slug: "kaya-tekstil",
      session: { access_token: "at", refresh_token: "rt" },
    });
    expect(backend.createUser).toHaveBeenCalledWith({
      email: invite.ownerEmail,
      password: owner.password,
      fullName: "Selin Kaya",
    });
    expect(backend.accept).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        phone: "+905321234567",
        emailDomain: "kayatekstil.com.tr",
        isPersonalEmail: false,
      }),
    );
  });

  it("still opens the firm when the sign-in after it fails", async () => {
    const { post } = setup({
      auth: { signIn: vi.fn(async () => ({ error: "captcha_failed" as const })) },
    });
    const res = await post(path, owner);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ slug: "kaya-tekstil", session: null });
  });

  it("asks for the terms and the owner's details", async () => {
    const { backend, post } = setup();
    const res = await post(path, { ...owner, acceptTerms: false, phone: "123" });
    expect(res.status).toBe(400);
    expect(Object.keys(((await res.json()) as { fields: object }).fields).sort()).toEqual([
      "acceptTerms",
      "phone",
    ]);
    expect(backend.createUser).not.toHaveBeenCalled();
  });

  it("removes the account it made when the firm cannot open", async () => {
    const { backend, post } = setup({
      backend: { accept: vi.fn(async () => Promise.reject({ code: "23505" })) },
    });
    const res = await post(path, owner);
    expect(res.status).toBe(409);
    expect(backend.deleteUser).toHaveBeenCalledWith("u1");
  });

  describe("with an account already there", () => {
    const has = { find: vi.fn(async () => ({ ...invite, hasAccount: true, hasPhone: true })) };
    const account = { ...owner, fullName: undefined, phone: undefined, password: "eskisifre" };

    it("checks the password and keeps the account as it is", async () => {
      const { backend, post } = setup({ backend: has });
      expect((await post(path, account)).status).toBe(201);
      expect(backend.createUser).not.toHaveBeenCalled();
      expect(backend.accept).toHaveBeenCalledWith(expect.objectContaining({ phone: null }));
    });

    it("stops at a wrong password, which counts toward the lock", async () => {
      const { backend, auth, post } = setup({
        backend: has,
        auth: { signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })) },
      });
      expect((await post(path, account)).status).toBe(401);
      expect(auth.recordFailure).toHaveBeenCalled();
      expect(backend.accept).not.toHaveBeenCalled();
    });

    it("never deletes an account it did not make", async () => {
      const { backend, post } = setup({
        backend: { ...has, accept: vi.fn(async () => Promise.reject({ code: "23505" })) },
      });
      expect((await post(path, account)).status).toBe(409);
      expect(backend.deleteUser).not.toHaveBeenCalled();
    });
  });
});
