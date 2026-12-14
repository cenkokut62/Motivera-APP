import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { AuthBackend } from "./auth";

const login = {
  email: "Ayse.Demir@KayaTekstil.com.tr ",
  password: "Guvenli2026Sifre",
  slug: "kaya-tekstil",
  turnstileToken: "token",
};

function setup(overrides: Partial<AuthBackend> = {}) {
  const backend: AuthBackend = {
    tenantName: vi.fn(async (slug: string) => (slug === "kaya-tekstil" ? "Kaya Tekstil" : null)),
    lockedUntil: vi.fn(async () => null),
    recordFailure: vi.fn(async () => ({ lockedUntil: null, notify: false })),
    recordSuccess: vi.fn(async () => undefined),
    signIn: vi.fn(async () => ({ userId: "u1", accessToken: "at", refreshToken: "rt" })),
    panelAccess: vi.fn(async () => "Kaya Tekstil"),
    hqAccess: vi.fn(async () => true),
    signOut: vi.fn(async () => undefined),
    recover: vi.fn(async () => "ok" as const),
    ...overrides,
  };
  const sendMail = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: backend,
    members: null,
    sendMail: sendMail as unknown as SendMail,
    sendSms: null,
    allowedOrigins: ["https://panel.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  return { app, backend, sendMail };
}

const post = (app: ReturnType<typeof createApp>, path: string, body: unknown, ip = "203.0.113.9") =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });

describe("POST /v1/auth/login", () => {
  it("returns the session and tenant for a panel user, address normalised", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      session: { access_token: "at", refresh_token: "rt" },
      tenant: { name: "Kaya Tekstil" },
    });
    expect(backend.signIn).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      password: login.password,
      captchaToken: "token",
    });
    expect(backend.recordSuccess).toHaveBeenCalledWith("ayse.demir@kayatekstil.com.tr");
  });

  it("wrong password counts a failure and answers generically", async () => {
    const { app, backend } = setup({
      signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })),
    });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_credentials" });
    expect(backend.recordFailure).toHaveBeenCalledOnce();
  });

  it("the failure that locks sends the lock e-mail and reports the lock", async () => {
    const until = new Date("2026-12-14T12:30:00Z");
    const { app, sendMail } = setup({
      signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })),
      recordFailure: vi.fn(async () => ({ lockedUntil: until, notify: true })),
    });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "locked", until: until.toISOString() });
    expect(sendMail).toHaveBeenCalledWith("ayse.demir@kayatekstil.com.tr", "login_locked", {
      lockedUntil: "14.12.2026 15:30",
      resetUrl: "https://panel.motivera.app/kaya-tekstil/sifremi-unuttum",
    });
  });

  it("a locked address is refused before Supabase is asked", async () => {
    const { app, backend } = setup({
      lockedUntil: vi.fn(async () => new Date(Date.now() + 60_000)),
    });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(429);
    expect(backend.signIn).not.toHaveBeenCalled();
  });

  it("a user without panel access is signed out", async () => {
    const { app, backend } = setup({ panelAccess: vi.fn(async () => null) });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "no_access" });
    expect(backend.signOut).toHaveBeenCalledWith("at");
  });

  it("captcha failure maps to the token field and is not counted", async () => {
    const { app, backend } = setup({
      signIn: vi.fn(async () => ({ error: "captcha_failed" as const })),
    });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(400);
    expect(backend.recordFailure).not.toHaveBeenCalled();
  });

  it("rejects an invalid body", async () => {
    const { app } = setup();
    const res = await post(app, "/v1/auth/login", { email: "x" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { fields: Record<string, string> };
    expect(Object.keys(body.fields)).toEqual(
      expect.arrayContaining(["email", "password", "slug", "turnstileToken"]),
    );
  });
});

describe("POST /v1/auth/recover", () => {
  it("asks Supabase with the tenant redirect and answers ok", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/recover", { ...login, password: undefined });
    expect(res.status).toBe(200);
    expect(backend.recover).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      captchaToken: "token",
      redirectTo: "https://panel.motivera.app/kaya-tekstil",
    });
  });

  it("answers ok without sending once the address limit is hit", async () => {
    const { app, backend } = setup();
    for (let i = 0; i < 4; i++)
      expect((await post(app, "/v1/auth/recover", login, `198.51.100.${i}`)).status).toBe(200);
    expect(backend.recover).toHaveBeenCalledTimes(3);
  });
});

describe("GET /v1/tenants/:slug/public", () => {
  it("returns the name or 404", async () => {
    const { app } = setup();
    expect(await (await app.request("/v1/tenants/kaya-tekstil/public")).json()).toEqual({
      name: "Kaya Tekstil",
    });
    expect((await app.request("/v1/tenants/yok-boyle/public")).status).toBe(404);
  });
});

describe("POST /v1/auth/hq/login", () => {
  const hqLogin = { email: login.email, password: login.password, turnstileToken: "token" };

  it("returns the session for HQ staff, no tenant", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/hq/login", hqLogin);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ session: { access_token: "at", refresh_token: "rt" } });
    expect(backend.hqAccess).toHaveBeenCalledWith("at");
  });

  it("answers like a wrong password for a non-HQ account and ends the session", async () => {
    const { app, backend } = setup({ hqAccess: vi.fn(async () => false) });
    const res = await post(app, "/v1/auth/hq/login", hqLogin);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_credentials" });
    expect(backend.signOut).toHaveBeenCalledWith("at");
  });

  it("uses the shared lock and points the lock e-mail at the HQ reset page", async () => {
    const until = new Date("2026-12-14T12:00:00Z");
    const { app, sendMail } = setup({
      signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })),
      recordFailure: vi.fn(async () => ({ lockedUntil: until, notify: true })),
    });
    const res = await post(app, "/v1/auth/hq/login", hqLogin);
    expect(res.status).toBe(429);
    expect(sendMail).toHaveBeenCalledWith(
      "ayse.demir@kayatekstil.com.tr",
      "login_locked",
      expect.objectContaining({ resetUrl: "https://hq.motivera.app/sifremi-unuttum" }),
    );
  });
});

describe("POST /v1/auth/hq/recover", () => {
  it("sends the reset link back to the HQ app", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/hq/recover", {
      email: "hq@motivera.app",
      turnstileToken: "t",
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(backend.recover).toHaveBeenCalledWith({
      email: "hq@motivera.app",
      captchaToken: "t",
      redirectTo: "https://hq.motivera.app",
    });
  });
});
