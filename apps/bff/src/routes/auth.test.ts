import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import { sha256, tempCodeHash } from "../temp-code";
import type { AuthBackend } from "./auth";

const login = {
  email: "Ayse.Demir@KayaTekstil.com.tr ",
  password: "Guvenli2026Sifre",
  turnstileToken: "token",
};

function setup(overrides: Partial<AuthBackend> = {}) {
  const backend: AuthBackend = {
    tenantName: vi.fn(async (slug: string) => (slug === "kaya-tekstil" ? "Kaya Tekstil" : null)),
    lockedUntil: vi.fn(async () => null),
    recordFailure: vi.fn(async () => ({ lockedUntil: null, notify: false })),
    recordSuccess: vi.fn(async () => undefined),
    signIn: vi.fn(async () => ({ userId: "u1", accessToken: "at", refreshToken: "rt" })),
    hasPanel: vi.fn(async () => true),
    hqAccess: vi.fn(async () => true),
    signOut: vi.fn(async () => undefined),
    startOwnerTransfer: vi.fn(async () => ({ until: "2026-12-31T09:00:00Z" })),
    sessionUser: vi.fn(async () => ({
      userId: "u1",
      email: "ayse.demir@kayatekstil.com.tr",
      phone: null,
    })),
    recover: vi.fn(async () => "ok" as const),
    verifyTempCode: vi.fn(async () => "invalid" as const),
    ticketUser: vi.fn(async () => null),
    setPassword: vi.fn(async () => "ok" as const),
    setOwnPassword: vi.fn(async () => "ok" as const),
    finishTempCode: vi.fn(async () => undefined),
    hasMobileCard: vi.fn(async () => true),
    resendTempCode: vi.fn(async () => null),
    resetPasswordCode: vi.fn(async () => null),
    markNotified: vi.fn(async () => undefined),
    ...overrides,
  };
  const sendMail = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: backend,
    sendMail: sendMail as unknown as SendMail,
    sendSms: null,
    allowedOrigins: ["https://panel.motivera.app"],
    panelUrl: "https://panel.motivera.app",
    tempCodeSecret: "test-secret",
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
  it("returns the session for a panel user, address normalised", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ session: { access_token: "at", refresh_token: "rt" } });
    expect(backend.hasPanel).toHaveBeenCalledWith("at");
    expect(backend.signIn).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      password: login.password,
      captchaToken: "token",
    });
    expect(backend.recordSuccess).toHaveBeenCalledWith("ayse.demir@kayatekstil.com.tr");
  });

  it("opens the session under the caller's device, not the server's", async () => {
    const { app, backend } = setup();
    await app.request("/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "okhttp/4.9.2" },
      body: JSON.stringify(login),
    });
    expect(backend.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ userAgent: "okhttp/4.9.2" }),
    );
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
      resetUrl: "https://panel.motivera.app/sifremi-unuttum",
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
    const { app, backend } = setup({ hasPanel: vi.fn(async () => false) });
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

  it("an unmapped Auth error answers 503 and is not counted", async () => {
    const { app, backend } = setup({
      signIn: vi.fn(async () => {
        throw new Error("upstream");
      }),
    });
    const res = await post(app, "/v1/auth/login", login);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(backend.recordFailure).not.toHaveBeenCalled();
  });

  it("still accepts the slug an open tab of the old panel sends", async () => {
    const { app } = setup();
    const res = await post(app, "/v1/auth/login", { ...login, slug: "kaya-tekstil" });
    expect(res.status).toBe(200);
  });

  it("rejects an invalid body", async () => {
    const { app } = setup();
    const res = await post(app, "/v1/auth/login", { email: "x" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { fields: Record<string, string> };
    expect(Object.keys(body.fields)).toEqual(
      expect.arrayContaining(["email", "password", "turnstileToken"]),
    );
  });
});

describe("POST /v1/auth/recover", () => {
  it("asks Supabase with the panel redirect and answers ok", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/recover", { ...login, password: undefined });
    expect(res.status).toBe(200);
    expect(backend.recover).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      captchaToken: "token",
      redirectTo: "https://panel.motivera.app",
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

describe("temporary code sign-in (doc §6)", () => {
  const wrong = { signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })) };
  const codeLogin = { ...login, password: "482913" };

  it("a correct code returns a set-password ticket, no session", async () => {
    const { app, backend } = setup({ ...wrong, verifyTempCode: vi.fn(async () => "ok" as const) });
    const res = await post(app, "/v1/auth/login", codeLogin);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; ticket: string; session?: unknown };
    expect(json.status).toBe("set_password");
    expect(json.session).toBeUndefined();
    expect(json.ticket).toMatch(/^[\w-]{43}$/);
    expect(backend.verifyTempCode).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      phone: undefined,
      codeHash: tempCodeHash("test-secret", "482913"),
      ticketHash: sha256(json.ticket),
    });
    expect(backend.hasPanel).not.toHaveBeenCalled();
  });

  it("a wrong code answers like a wrong password and counts toward the lock", async () => {
    const { app, backend } = setup(wrong);
    const res = await post(app, "/v1/auth/login", codeLogin);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_credentials" });
    expect(backend.recordFailure).toHaveBeenCalledOnce();
  });

  it("a revoked code answers the same way and logs only the event name", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { app } = setup({ ...wrong, verifyTempCode: vi.fn(async () => "revoked" as const) });
    const res = await post(app, "/v1/auth/login", codeLogin);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_credentials" });
    expect(info).toHaveBeenCalledWith("temp_code_revoked");
    expect(JSON.stringify(info.mock.calls)).not.toContain("482913");
    info.mockRestore();
  });

  it("a locked identifier is refused before any code check", async () => {
    const { app, backend } = setup({
      ...wrong,
      lockedUntil: vi.fn(async () => new Date("2026-12-15T12:00:00Z")),
    });
    const res = await post(app, "/v1/auth/login", codeLogin);
    expect(res.status).toBe(429);
    expect(backend.verifyTempCode).not.toHaveBeenCalled();
  });

  it("other passwords never reach the code check", async () => {
    const { app, backend } = setup(wrong);
    await post(app, "/v1/auth/login", login);
    expect(backend.verifyTempCode).not.toHaveBeenCalled();
  });

  it("HQ sign-in does not accept codes", async () => {
    const { app, backend } = setup(wrong);
    const res = await post(app, "/v1/auth/hq/login", {
      email: codeLogin.email,
      password: codeLogin.password,
      turnstileToken: "token",
    });
    expect(res.status).toBe(401);
    expect(backend.verifyTempCode).not.toHaveBeenCalled();
  });

  it("mobile: phone and code give a ticket; the lock is keyed by the phone", async () => {
    const { app, backend } = setup({ ...wrong, verifyTempCode: vi.fn(async () => "ok" as const) });
    const res = await post(app, "/v1/auth/temp-login", {
      phone: "+905321234567",
      code: "482913",
      turnstileToken: "token",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("set_password");
    expect(backend.signIn).toHaveBeenCalledWith({
      email: undefined,
      phone: "+905321234567",
      password: "482913",
      captchaToken: "token",
    });
    expect(backend.lockedUntil).toHaveBeenCalledWith("+905321234567");
  });
});

describe("POST /v1/auth/set-password", () => {
  const ticket = "a".repeat(43);

  it("sets the password for the ticket's account, then removes the code", async () => {
    const { app, backend } = setup({ ticketUser: vi.fn(async () => "u9") });
    const res = await post(app, "/v1/auth/set-password", { ticket, password: "YeniSifre2026" });
    expect(res.status).toBe(200);
    expect(backend.ticketUser).toHaveBeenCalledWith(sha256(ticket));
    expect(backend.setPassword).toHaveBeenCalledWith("u9", "YeniSifre2026");
    expect(backend.finishTempCode).toHaveBeenCalledWith("u9");
  });

  it("an unknown or expired ticket is refused", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/set-password", { ticket, password: "YeniSifre2026" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_ticket" });
    expect(backend.setPassword).not.toHaveBeenCalled();
  });

  it("the password policy applies (10+, upper, lower, digit); the code stays", async () => {
    const { app, backend } = setup({ ticketUser: vi.fn(async () => "u9") });
    const res = await post(app, "/v1/auth/set-password", { ticket, password: "123456" });
    expect(res.status).toBe(400);
    expect(backend.finishTempCode).not.toHaveBeenCalled();
  });
});

describe("mobile sign-in (PR 2.4a)", () => {
  const mobile = { phone: "+905321234567", password: "Guvenli2026Sifre", turnstileToken: "token" };

  it("returns a session for a card holder", async () => {
    const { app, backend } = setup();
    const res = await post(app, "/v1/auth/mobile/login", mobile);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ session: { access_token: "at", refresh_token: "rt" } });
    expect(backend.signIn).toHaveBeenCalledWith({
      phone: mobile.phone,
      password: mobile.password,
      captchaToken: "token",
    });
  });

  it("an account without a card gets no session", async () => {
    const { app, backend } = setup({ hasMobileCard: vi.fn(async () => false) });
    const res = await post(app, "/v1/auth/mobile/login", mobile);
    expect(res.status).toBe(403);
    expect(backend.signOut).toHaveBeenCalledWith("at");
  });

  it("the temporary code in the password field asks for a new password", async () => {
    const { app } = setup({
      signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })),
      verifyTempCode: vi.fn(async () => "ok" as const),
    });
    const res = await post(app, "/v1/auth/mobile/login", { ...mobile, password: "482913" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "set_password" });
  });
});

describe("POST /v1/auth/mobile/resend-code", () => {
  const body = { phone: "+905321234567", turnstileToken: "token" };

  function resendSetup(captcha = true) {
    const sms = vi.fn(async () => "555");
    const resendTempCode = vi.fn(async () => ({
      userId: "u2",
      phone: "905321234567",
      tenantName: "Kaya Tekstil",
    }));
    const markNotified = vi.fn(async () => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: captcha }))),
    );
    const app = createApp({
      signup: null,
      auth: { resendTempCode, markNotified } as unknown as AuthBackend,
      sendMail: null,
      sendSms: sms,
      turnstileSecret: "ts",
      tempCodeSecret: "test-secret",
      allowedOrigins: [],
      panelUrl: "https://panel.motivera.app",
    });
    return { app, sms, resendTempCode, markNotified };
  }

  it("sends a new code by SMS and stores its order id", async () => {
    const { app, sms, markNotified } = resendSetup();
    const res = await post(app, "/v1/auth/mobile/resend-code", body);
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(markNotified).toHaveBeenCalledWith("u2", null, "555"));
    expect(sms).toHaveBeenCalledWith(
      "+905321234567",
      expect.stringMatching(/^Kaya Tekstil personel hesabınız için yeni geçici kodunuz: \d{6} /),
    );
    vi.unstubAllGlobals();
  });

  it("a fourth request in an hour sends nothing but still answers ok", async () => {
    const { app, resendTempCode } = resendSetup();
    for (let i = 0; i < 4; i++)
      expect((await post(app, "/v1/auth/mobile/resend-code", body)).status).toBe(200);
    await vi.waitFor(() => expect(resendTempCode).toHaveBeenCalledTimes(3));
    vi.unstubAllGlobals();
  });

  it("a failed captcha is refused before anything is issued", async () => {
    const { app, resendTempCode } = resendSetup(false);
    expect((await post(app, "/v1/auth/mobile/resend-code", body)).status).toBe(400);
    expect(resendTempCode).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("POST /v1/auth/mobile/forgot-password (PR 2.4c)", () => {
  const body = { phone: "+905321234567", turnstileToken: "token" };
  const person = (userId: string) => ({
    userId,
    phone: "905321234567",
    tenantName: "Kaya Tekstil",
  });

  function forgotSetup(reset: boolean) {
    const sms = vi.fn(async () => "556");
    const auth = {
      resetPasswordCode: vi.fn(async () => (reset ? person("u3") : null)),
      resendTempCode: vi.fn(async () => person("u4")),
      markNotified: vi.fn(async () => undefined),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: true }))),
    );
    const app = createApp({
      signup: null,
      auth: auth as unknown as AuthBackend,
      sendMail: null,
      sendSms: sms,
      turnstileSecret: "ts",
      tempCodeSecret: "test-secret",
      allowedOrigins: [],
      panelUrl: "https://panel.motivera.app",
    });
    return { app, sms, auth };
  }

  it("sends a 30-minute reset code to an account with a password", async () => {
    const { app, sms, auth } = forgotSetup(true);
    expect((await post(app, "/v1/auth/mobile/forgot-password", body)).status).toBe(200);
    await vi.waitFor(() => expect(auth.markNotified).toHaveBeenCalledWith("u3", null, "556"));
    expect(sms).toHaveBeenCalledWith(
      "+905321234567",
      expect.stringMatching(/şifre yenileme kodunuz: \d{6} \(30 dakika geçerli\)/),
    );
    expect(auth.resendTempCode).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("an account still waiting for its password gets its first-login code", async () => {
    const { app, sms } = forgotSetup(false);
    expect((await post(app, "/v1/auth/mobile/forgot-password", body)).status).toBe(200);
    await vi.waitFor(() =>
      expect(sms).toHaveBeenCalledWith("+905321234567", expect.stringMatching(/geçici kodunuz/)),
    );
    vi.unstubAllGlobals();
  });
});

describe("POST /v1/auth/change-password (PR 2.4d)", () => {
  const body = {
    currentPassword: "EskiSifre2025",
    password: "YeniSifre2026",
    confirm: "YeniSifre2026",
    turnstileToken: "token",
  };
  const send = (app: ReturnType<typeof setup>["app"], b: object, token = "at0") =>
    app.request("/v1/auth/change-password", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://panel.motivera.app",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(b),
    });

  it("checks the current password, closes that session, sets the new one", async () => {
    const { app, backend } = setup();
    const res = await send(app, body);
    expect(res.status).toBe(200);
    expect(backend.signIn).toHaveBeenCalledWith({
      email: "ayse.demir@kayatekstil.com.tr",
      phone: undefined,
      password: "EskiSifre2025",
      captchaToken: "token",
    });
    expect(backend.signOut).toHaveBeenCalledWith("at");
    // own session ("at0" is the caller's token): it is not closed by the change
    expect(backend.setOwnPassword).toHaveBeenCalledWith("at0", "YeniSifre2026");
    expect(backend.setPassword).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true });
  });

  it("falls back to the admin path and says the session ended when re-authentication is required", async () => {
    const { app, backend } = setup({ setOwnPassword: vi.fn(async () => "reauth_needed" as const) });
    const res = await send(app, body);
    expect(res.status).toBe(200);
    expect(backend.setPassword).toHaveBeenCalledWith("u1", "YeniSifre2026");
    expect(await res.json()).toEqual({ ok: true, sessionEnded: true });
  });

  it("a wrong current password is a field error and counts toward the lock", async () => {
    const { app, backend } = setup({
      signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })),
    });
    const res = await send(app, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "validation",
      fields: { currentPassword: "Mevcut şifre yanlış" },
    });
    expect(backend.recordFailure).toHaveBeenCalledOnce();
    expect(backend.setOwnPassword).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const { app } = setup({ sessionUser: vi.fn(async () => null) });
    expect((await send(app, body, "")).status).toBe(401);
  });

  it("a phone-only account is checked by phone", async () => {
    const { app, backend } = setup({
      sessionUser: vi.fn(async () => ({ userId: "u2", email: null, phone: "905321234567" })),
    });
    expect((await send(app, body)).status).toBe(200);
    expect(backend.lockedUntil).toHaveBeenCalledWith("+905321234567");
  });
});

describe("POST /v1/auth/owner-transfer", () => {
  const body = {
    slug: "kaya-tekstil",
    employeeId: "50000000-0000-4000-a000-000000000001",
    password: "EskiSifre2025",
    turnstileToken: "token",
  };
  const send = (app: ReturnType<typeof setup>["app"], token = "at0") =>
    app.request("/v1/auth/owner-transfer", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  it("checks the password, closes that session, asks the new owner", async () => {
    const { app, backend } = setup();
    const res = await send(app);
    expect(res.status).toBe(200);
    expect(backend.signOut).toHaveBeenCalledWith("at");
    expect(backend.startOwnerTransfer).toHaveBeenCalledWith(
      "at0",
      "u1",
      body.slug,
      body.employeeId,
    );
  });

  it("starts nothing without a session or with a wrong password", async () => {
    const wrong = setup({ signIn: vi.fn(async () => ({ error: "invalid_credentials" as const })) });
    expect((await send(wrong.app, "")).status).toBe(401);
    const res = await send(wrong.app);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ fields: { password: "Şifre yanlış" } });
    expect(wrong.backend.startOwnerTransfer).not.toHaveBeenCalled();
  });

  it("passes on why a person cannot take over, and refuses someone who is not the owner", async () => {
    const message = "Bu kişinin giriş hesabı yok. Önce kartından hesap açın.";
    const refused = setup({
      startOwnerTransfer: vi.fn(async () => ({ error: "refused" as const, message })),
    });
    expect(await (await send(refused.app)).json()).toMatchObject({
      fields: { employeeId: message },
    });
    const other = setup({
      startOwnerTransfer: vi.fn(async () => ({ error: "forbidden" as const })),
    });
    expect((await send(other.app)).status).toBe(403);
  });
});
