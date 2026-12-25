import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { type SecurityBackend, createSecurity } from "./security";

function setup(blocked: { kind: "ip" | "phone"; value: string }[] = []) {
  const backend: SecurityBackend = {
    blocklist: vi.fn(async () => blocked),
    record: vi.fn(async () => ({ alerts: [], emails: [] })),
  };
  const sendMail = vi.fn(async () => undefined);
  const security = createSecurity(backend, sendMail, "https://hq.example");
  const app = new Hono();
  app.use("*", security.gate);
  app.post("/v1/auth/mobile/login", (c) => c.json({ error: "invalid_credentials" }, 401));
  app.post("/v1/auth/hq/login", (c) => c.json({ ok: true }));
  app.post("/v1/auth/mobile/resend-code", (c) => c.json({ ok: true }));
  const post = (path: string, body: object, ip = "203.0.113.9") =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });
  return { backend, sendMail, security, post };
}

describe("security", () => {
  it("turns a blocked address away, but not from HQ sign-in", async () => {
    const { post } = setup([{ kind: "ip", value: "203.0.113.9" }]);
    expect((await post("/v1/auth/mobile/login", {})).status).toBe(429);
    expect((await post("/v1/auth/hq/login", {})).status).toBe(200);
    expect((await post("/v1/auth/mobile/login", {}, "203.0.113.10")).status).toBe(401);
  });

  it("matches a blocked number however it is written, and sends it nothing", async () => {
    const { post, security } = setup([{ kind: "phone", value: "+905321234567" }]);
    expect((await post("/v1/auth/mobile/login", { phone: "0532 123 45 67" })).status).toBe(429);
    const code = await post("/v1/auth/mobile/resend-code", { phone: "+905321234567" });
    expect([code.status, await code.json()]).toEqual([200, { ok: true }]);
    const send = vi.fn(async () => undefined);
    await expect(security.guardSms(send)!("905321234567", "kod")).rejects.toThrow("blocked_number");
    expect(send).not.toHaveBeenCalled();
  });

  it("writes counts together and mails the alerts", async () => {
    const { post, security, backend, sendMail } = setup();
    vi.mocked(backend.record).mockResolvedValue({
      alerts: [{ kind: "login_failed", hits: 30, minutes: 10 }],
      emails: ["guvenlik@example.invalid"],
    });
    await post("/v1/auth/mobile/login", {});
    await post("/v1/auth/mobile/login", {});
    expect(backend.record).not.toHaveBeenCalled();
    await security.flush();
    expect(backend.record).toHaveBeenCalledWith([
      {
        kind: "login_failed",
        ip: "203.0.113.9",
        phone: null,
        path: "/v1/auth/mobile/login",
        hits: 2,
      },
    ]);
    expect(sendMail).toHaveBeenCalledWith("guvenlik@example.invalid", "security_alert", {
      summary: "Son 10 dakikada 30 hatalı giriş",
      hqUrl: "https://hq.example/guvenlik",
    });
  });
});
