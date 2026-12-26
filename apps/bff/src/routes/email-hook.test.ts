import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";

const KEY = Buffer.from("test-email-hook-secret-000000000");
const SECRET = `v1,whsec_${KEY.toString("base64")}`;

function setup(
  send: SendMail | null = vi.fn(async () => undefined),
  secret: string | undefined = SECRET,
) {
  const app = createApp({
    signup: null,
    auth: null,
    sendMail: send,
    sendSms: null,
    emailHookSecret: secret,
    supabaseUrl: "https://ref.supabase.co",
    allowedOrigins: [],
    panelUrl: "https://panel.motivera.app",
    hqUrl: "https://hq.motivera.app",
  });
  const call = (type: string, data: object = {}, user: object = {}, sign = true) => {
    const body = JSON.stringify({
      user: { email: "selin@example.com", ...user },
      email_data: {
        email_action_type: type,
        token_hash: "h1",
        token_hash_new: "",
        redirect_to: "",
        ...data,
      },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", KEY).update(`msg_1.${ts}.${body}`).digest("base64");
    return app.request("/v1/hooks/send-email", {
      method: "POST",
      headers: {
        "webhook-id": "msg_1",
        "webhook-timestamp": ts,
        "webhook-signature": `v1,${sign ? sig : "AAAA"}`,
      },
      body,
    });
  };
  return { call, send };
}

describe("Supabase Send Email hook", () => {
  const logs = { error: vi.fn(), warn: vi.fn() };
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(logs.error);
    vi.spyOn(console, "warn").mockImplementation(logs.warn);
  });
  afterEach(() => {
    // Neither the address nor a token may reach the logs.
    expect(JSON.stringify([...logs.error.mock.calls, ...logs.warn.mock.calls])).not.toMatch(
      /example\.com|h1|h2/,
    );
    vi.restoreAllMocks();
  });

  it("sends nothing without the secret, the mailer or a valid signature", async () => {
    const off = setup(undefined, "");
    expect((await off.call("signup")).status).toBe(503);
    expect(off.send).not.toHaveBeenCalled();
    expect((await setup(null).call("signup")).status).toBe(503);
    const { call, send } = setup();
    expect((await call("signup", {}, {}, false)).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it("builds the links the panel and HQ pages read", async () => {
    const { call, send } = setup();
    const link = async (type: string, data?: object) => {
      expect((await call(type, data)).status).toBe(200);
      return vi.mocked(send!).mock.lastCall;
    };
    expect(
      await link("signup", { redirect_to: "https://panel.motivera.app/kaya-tekstil/" }),
    ).toEqual([
      "selin@example.com",
      "auth_confirmation",
      { actionUrl: "https://panel.motivera.app/kaya-tekstil/dogrula?token_hash=h1&type=email" },
      { idempotencyKey: "msg_1" },
    ]);
    expect((await link("recovery"))![2]).toEqual({
      actionUrl: "https://panel.motivera.app/sifre-yenile?token_hash=h1&type=recovery",
    });
    expect((await link("invite"))![2]).toEqual({
      actionUrl: "https://hq.motivera.app/davet?token_hash=h1&type=invite",
    });
  });

  it("e-mail change: each address gets its own token (the payload names are reversed)", async () => {
    const { call, send } = setup();
    const redirect_to = "https://panel.motivera.app/kaya";
    await call(
      "email_change",
      { token_hash_new: "h2", redirect_to },
      { new_email: "yeni@example.com" },
    );
    const url = (hash: string) =>
      `https://ref.supabase.co/auth/v1/verify?token=${hash}&type=email_change&redirect_to=${encodeURIComponent(redirect_to)}`;
    expect(vi.mocked(send!).mock.calls).toEqual([
      [
        "yeni@example.com",
        "auth_email_change",
        { newEmail: "yeni@example.com", actionUrl: url("h1") },
        { idempotencyKey: "msg_1-new", localeOf: "selin@example.com" },
      ],
      [
        "selin@example.com",
        "auth_email_change",
        { newEmail: "yeni@example.com", actionUrl: url("h2") },
        { idempotencyKey: "msg_1-current", localeOf: "selin@example.com" },
      ],
    ]);
    vi.mocked(send!).mockClear();
    await call("email_change", {}, { new_email: "yeni@example.com" });
    expect(vi.mocked(send!).mock.calls.map((x) => x[0])).toEqual(["yeni@example.com"]);
  });

  it("password notice goes out, other notices pass, mailed codes are refused", async () => {
    const { call, send } = setup();
    expect((await call("password_changed_notification", { token_hash: "" })).status).toBe(200);
    expect(vi.mocked(send!).mock.lastCall![1]).toBe("auth_password_changed");
    vi.mocked(send!).mockClear();
    expect((await call("mfa_factor_enrolled_notification")).status).toBe(200);
    for (const type of ["magiclink", "email", "reauthentication", "constructor"])
      expect((await call(type)).status).toBe(403);
    expect((await call("signup", { token_hash: "" })).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("asks Supabase to try again when the mail did not leave", async () => {
    const res = await setup(
      vi.fn(async () => Promise.reject(new Error("resend auth_recovery: HTTP 500"))),
    ).call("recovery");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("2");
  });
});
