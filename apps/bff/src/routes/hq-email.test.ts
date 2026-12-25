import { EMAIL_TEMPLATES } from "@motivera/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { SendMail } from "../mail";
import type { AuthBackend } from "./auth";

const { subject, html, text } = EMAIL_TEMPLATES.auth_recovery;
const draft = { key: "auth_recovery", subject, html, text };

function setup(
  allowed = true,
  sendMail: SendMail | null = vi.fn(async () => undefined),
  secret?: string,
) {
  const can = vi.fn(async () => allowed);
  const app = createApp({
    signup: null,
    auth: {
      sessionUser: vi.fn(async () => ({ userId: "u1", email: "ekip@example.com", phone: null })),
    } as unknown as AuthBackend,
    hqPermission: can,
    sendMail,
    sendSms: null,
    emailHookSecret: secret,
    allowedOrigins: ["https://hq.motivera.app"],
    panelUrl: "https://panel.motivera.app",
  });
  const call = (path: string, body?: unknown, token: string | null = "tok") =>
    app.request(`/v1/hq/email-templates${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { call, can, sendMail };
}

describe("HQ system e-mail texts", () => {
  it("needs an HQ session with hq.email_templates.edit", async () => {
    expect((await setup().call("/test", draft, null)).status).toBe(401);
    const { call, can, sendMail } = setup(false);
    expect((await call("/test", draft)).status).toBe(403);
    expect((await call("")).status).toBe(403);
    expect(can).toHaveBeenCalledWith("tok", "hq.email_templates.edit");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("says whether the Supabase hook is set up", async () => {
    expect(await (await setup().call("")).json()).toEqual({ hookReady: false });
    expect(await (await setup(true, null, "v1,whsec_eA==").call("")).json()).toEqual({
      hookReady: true,
    });
  });

  it("sends the draft with sample values to the caller, whatever address the body names", async () => {
    const { call, sendMail } = setup();
    const res = await call("/test", { ...draft, subject: "Yeni konu", to: "baskasi@example.com" });
    expect(await res.json()).toEqual({ ok: true, to: "ekip@example.com" });
    expect(sendMail).toHaveBeenCalledWith(
      "ekip@example.com",
      "auth_recovery",
      { actionUrl: EMAIL_TEMPLATES.auth_recovery.placeholders.actionUrl.example },
      { content: { subject: "Deneme: Yeni konu", html, text } },
    );
  });

  it("refuses a broken text, an unknown key and too many tries", async () => {
    const { call } = setup();
    expect((await call("/test", { ...draft, html: "<p>bağlantısız</p>" })).status).toBe(400);
    expect((await call("/test", { ...draft, key: "constructor" })).status).toBe(400);
    expect((await setup(true, null).call("/test", draft)).status).toBe(503);
    for (let i = 0; i < 20; i++) expect((await call("/test", draft)).status).toBe(200);
    expect((await call("/test", draft)).status).toBe(429);
  });

  it("sends a designed firm mail with sample values to the caller", async () => {
    const { call, sendMail } = setup();
    const mail = { subject: "{{firma}} için", body: "Merhaba {{ad}}", html: "<p>{{metin}}</p>" };
    expect((await setup(false).call("/firm-test", mail)).status).toBe(403);
    expect((await call("/firm-test", mail)).status).toBe(200);
    expect(sendMail).toHaveBeenCalledWith(
      "ekip@example.com",
      "firm_message",
      expect.objectContaining({ subject: "Deneme: Ege Gıda için", body: "Merhaba Selin" }),
      { html: "<p>Merhaba Selin</p>" },
    );
    expect((await call("/firm-test", { ...mail, html: null })).status).toBe(200);
    for (const bad of [{ html: "<p>metinsiz</p>" }, { body: "{{soyad}}" }, { subject: "a\nb" }])
      expect((await call("/firm-test", { ...mail, ...bad })).status).toBe(400);
  });
});
