import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import type { SignupBackend } from "./routes/signup";
import type { SendSms } from "./sms";
import { verifyWebhook } from "./webhook-signature";

const valid = {
  fullName: "Ayşe Demir",
  email: "ayse.demir@demirlojistik.com.tr",
  phone: "0532 123 45 67",
  password: "Guvenli2026Sifre",
  companyName: "Demir Lojistik A.Ş.",
  slug: "demir-lojistik",
  employeeRange: "51-200",
  sector: "logistics",
  title: "hr",
  acceptTerms: true,
  marketingConsent: true,
  turnstileToken: "token",
};

function setup(overrides: Partial<SignupBackend> = {}, sendSms: SendSms | null = null) {
  const backend: SignupBackend = {
    conflicts: vi.fn(async () => []),
    signUp: vi.fn(async () => ({ userId: "u1" })),
    createTenant: vi.fn(async () => undefined),
    deleteUser: vi.fn(async () => undefined),
    ...overrides,
  };
  const app = createApp({
    signup: backend,
    auth: null,
    sendMail: null,
    sendSms,
    smsHookSecret: SECRET,
    allowedOrigins: ["https://motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  return { app, backend };
}

const post = (app: ReturnType<typeof createApp>, body: unknown, ip = "203.0.113.1") =>
  app.request("/v1/signup", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });

it("GET /health returns ok", async () => {
  const res = await setup().app.request("/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

it("sends the security headers and keeps the approval page's own referrer policy", async () => {
  const { app } = setup();
  const res = await app.request("/health");
  expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  const page = await app.request("/v1/approval/some-token");
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
});

describe("POST /v1/signup", () => {
  it("creates the user and tenant with normalized data", async () => {
    const { app, backend } = setup();
    const res = await post(app, valid);
    expect(res.status).toBe(201);
    expect(backend.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        captchaToken: "token",
        redirectTo: "https://panel.motivera.app/demir-lojistik",
      }),
    );
    expect(backend.createTenant).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        phone: "+905321234567",
        emailDomain: "demirlojistik.com.tr",
        isPersonalEmail: false,
        marketingConsent: true,
      }),
    );
  });

  it("returns field errors in Turkish", async () => {
    const res = await post(setup().app, { ...valid, phone: "123", acceptTerms: false });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { fields: Record<string, string> };
    expect(Object.keys(body.fields).sort()).toEqual(["acceptTerms", "phone"]);
  });

  it("silently drops honeypot submissions", async () => {
    const { app, backend } = setup();
    expect((await post(app, { ...valid, website: "http://spam.example" })).status).toBe(201);
    expect(backend.signUp).not.toHaveBeenCalled();
  });

  it("refuses disposable e-mail domains", async () => {
    const res = await post(setup().app, { ...valid, email: "x@mailinator.com" });
    expect(res.status).toBe(400);
  });

  it("flags personal domains and skips the domain abuse check", async () => {
    const { app, backend } = setup();
    await post(app, { ...valid, email: "ayse@gmail.com" });
    expect(backend.conflicts).toHaveBeenCalledWith("demir-lojistik", "+905321234567", "");
    expect(backend.createTenant).toHaveBeenCalledWith(
      expect.objectContaining({ isPersonalEmail: true }),
    );
  });

  it("does not reveal whether the phone or the domain matched", async () => {
    const res = await post(setup({ conflicts: vi.fn(async () => ["phone"]) }).app, valid);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "conflict",
      message: expect.stringContaining("telefon numarası veya e-posta"),
    });
  });

  it("maps a taken slug to the slug field", async () => {
    const res = await post(setup({ conflicts: vi.fn(async () => ["slug"]) }).app, valid);
    expect(((await res.json()) as { fields: object }).fields).toHaveProperty("slug");
  });

  it("maps a failed captcha to the turnstile field", async () => {
    const res = await post(
      setup({ signUp: vi.fn(async () => ({ error: "captcha_failed" as const })) }).app,
      valid,
    );
    expect(res.status).toBe(400);
  });

  it("removes the auth user when tenant creation loses a race", async () => {
    const { app, backend } = setup({
      createTenant: vi.fn(async () => {
        throw Object.assign(new Error("dup"), { code: "23505" });
      }),
    });
    expect((await post(app, valid)).status).toBe(409);
    expect(backend.deleteUser).toHaveBeenCalledWith("u1");
  });

  it("allows 3 signup attempts per IP per hour", async () => {
    const { app } = setup();
    for (let i = 0; i < 3; i++) expect((await post(app, valid, "198.51.100.7")).status).toBe(201);
    expect((await post(app, valid, "198.51.100.7")).status).toBe(429);
    expect((await post(app, valid, "198.51.100.8")).status).toBe(201);
  });

  it("answers CORS preflight only for allowed origins", async () => {
    const { app } = setup();
    const res = await app.request("/v1/signup", {
      method: "OPTIONS",
      headers: { origin: "https://motivera.app", "access-control-request-method": "POST" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("https://motivera.app");
    const bad = await app.request("/v1/signup", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("GET /v1/signup/slug-available", () => {
  it("reports taken, free and invalid slugs", async () => {
    const { app } = setup({
      conflicts: vi.fn(async (slug: string) => (slug === "alinmis" ? ["slug"] : [])),
    });
    const q = async (s: string) =>
      (await app.request(`/v1/signup/slug-available?slug=${s}`)).json();
    expect(await q("alinmis")).toMatchObject({ available: false });
    expect(await q("bos-adres")).toMatchObject({ available: true });
    expect(await q("kayit")).toMatchObject({ available: false });
  });
});

// Standard Webhooks test vector shape: secret "v1,whsec_<base64>".
const SECRET = `v1,whsec_${Buffer.from("test-secret-0123456789abcdef").toString("base64")}`;
function signed(body: string, ts = Math.floor(Date.now() / 1000)) {
  const key = Buffer.from(SECRET.replace("v1,whsec_", ""), "base64");
  const sig = createHmac("sha256", key).update(`msg_1.${ts}.${body}`).digest("base64");
  return {
    "webhook-id": "msg_1",
    "webhook-timestamp": String(ts),
    "webhook-signature": `v1,${sig}`,
  };
}
const hookBody = (phone: string) => JSON.stringify({ user: { phone }, sms: { otp: "123456" } });

describe("POST /v1/hooks/send-sms", () => {
  it("rejects a bad signature", async () => {
    const body = hookBody("905321234567");
    const res = await setup().app.request("/v1/hooks/send-sms", {
      method: "POST",
      headers: { ...signed(body), "webhook-signature": "v1,AAAA" },
      body,
    });
    expect(res.status).toBe(401);
  });

  it("refuses every SMS: Supabase Auth sends none (decision 2026-12-17)", async () => {
    const send = vi.fn(async () => undefined);
    const body = hookBody("905321234567");
    const res = await setup({}, send).app.request("/v1/hooks/send-sms", {
      method: "POST",
      headers: signed(body),
      body,
    });
    expect(res.status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("verifyWebhook", () => {
  it("rejects stale timestamps", () => {
    const body = "{}";
    const h = signed(body, 1_000);
    expect(
      verifyWebhook(
        SECRET,
        {
          id: h["webhook-id"],
          timestamp: h["webhook-timestamp"],
          signature: h["webhook-signature"],
        },
        body,
        1_000 + 301,
      ),
    ).toBe(false);
  });
});

describe("security gate on the real app", () => {
  it("covers sign-up and HQ sign-in, not webhooks", async () => {
    const record = vi.fn(async () => ({ alerts: [], emails: [] }));
    const app = createApp({
      signup: null,
      auth: null,
      sendMail: null,
      sendSms: null,
      security: { blocklist: async () => [{ kind: "ip", value: "203.0.113.9" }], record },
      allowedOrigins: [],
      panelUrl: "https://panel.example",
    });
    const post = (path: string) =>
      app.request(path, {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.9" },
        body: "{}",
      });
    expect((await post("/v1/signup")).status).toBe(429);
    expect((await post("/v1/auth/mobile/login")).status).toBe(429);
    // Not turned away: these answer for themselves (503 without their backends).
    expect((await post("/v1/auth/hq/login")).status).toBe(503);
    expect((await post("/v1/webhooks/polar")).status).toBe(503);
  });
});

describe("flood and size limits", () => {
  const app = () =>
    createApp({
      signup: null,
      auth: null,
      sendMail: null,
      sendSms: null,
      allowedOrigins: [],
      panelUrl: "https://p.test",
      now: () => 0,
    });
  it("lets the panel read a refusal", async () => {
    const a = createApp({
      signup: null,
      auth: null,
      sendMail: null,
      sendSms: null,
      allowedOrigins: ["https://p.test"],
      panelUrl: "https://p.test",
    });
    const res = await a.request("/v1/auth/login", {
      method: "POST",
      headers: { origin: "https://p.test" },
      body: "x".repeat(1024 * 1024 + 1),
    });
    expect(res.status).toBe(413);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://p.test");
  });
  it("refuses a body over 1 MB", async () => {
    const res = await app().request("/v1/auth/login", {
      method: "POST",
      body: "x".repeat(1024 * 1024 + 1),
    });
    expect(res.status).toBe(413);
  });
  it("turns away one caller past 600 a minute, but not signed server calls", async () => {
    const a = app();
    const from = { headers: { "x-real-ip": "203.0.113.9" } };
    for (let i = 0; i < 600; i++) await a.request("/v1/mobile/config", from);
    expect((await a.request("/v1/mobile/config", from)).status).toBe(429);
    const hook = await a.request("/v1/webhooks/polar", { ...from, method: "POST" });
    expect(hook.status).not.toBe(429);
  });
});

describe("leaked passwords", () => {
  it("are named on the check the reset page calls", async () => {
    const app = createApp({
      signup: null,
      auth: {} as never,
      sendMail: null,
      sendSms: null,
      allowedOrigins: [],
      panelUrl: "https://p.test",
      breached: async (p) => p === "Password1234",
    });
    const ask = async (password: string) =>
      (
        await app.request("/v1/auth/password-check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password }),
        })
      ).json();
    expect(await ask("Password1234")).toMatchObject({ breached: true });
    expect(await ask("Guvenli2026Sifre")).toEqual({ breached: false });
  });
});
