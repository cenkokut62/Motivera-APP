import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendSms } from "../sms";
import { TEST_SMS_TEXT } from "./hq-sms";

function setup(allowed = true, sendSms: SendSms | null = vi.fn(async () => "42")) {
  const can = vi.fn(async () => allowed);
  const app = createApp({
    signup: null,
    auth: null,
    hqPermission: can,
    sendMail: null,
    sendSms,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  const post = (body: unknown, token: string | null = "tok") =>
    app.request("/v1/hq/sms/test", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  return { post, can, sendSms };
}

describe("HQ test SMS", () => {
  it("needs an HQ session with hq.mobile.manage", async () => {
    expect((await setup().post({ phone: "+905321112233" }, null)).status).toBe(401);
    const { post, can } = setup(false);
    expect((await post({ phone: "+905321112233" })).status).toBe(403);
    expect(can).toHaveBeenCalledWith("tok", "hq.mobile.manage");
  });

  it("sends the fixed text and returns the order id", async () => {
    const { post, sendSms } = setup();
    const res = await post({ phone: "+905321112233" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, orderId: "42" });
    expect(sendSms).toHaveBeenCalledWith("+905321112233", TEST_SMS_TEXT);
  });

  it("refuses a bad number, SMS off, and a sixth try in an hour", async () => {
    expect((await setup().post({ phone: "05321112233" })).status).toBe(400);
    expect((await setup(true, null).post({ phone: "+905321112233" })).status).toBe(503);
    const { post } = setup();
    for (let i = 0; i < 5; i++) expect((await post({ phone: "+905321112233" })).status).toBe(200);
    expect((await post({ phone: "+905321112233" })).status).toBe(429);
  });

  it("reports the provider code when sending fails", async () => {
    const { post } = setup(
      true,
      vi.fn(async () => Promise.reject(new Error("iletimerkezi 451"))),
    );
    const res = await post({ phone: "+905321112233" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "send_failed", provider: "451" });
  });
});
