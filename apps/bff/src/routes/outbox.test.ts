import { describe, expect, it, vi } from "vitest";
import { type OutboxBackend, type OutboxRow, deliver, outboxRoutes } from "./outbox";

const row: OutboxRow = {
  id: "o1",
  channel: "email",
  template: "approval_requested",
  attempts: 1,
  toEmail: "selin@kayatekstil.com.tr",
  toPhone: "+905550001122",
  toName: "Selin",
  tenantSlug: "kaya-tekstil",
  flowName: "Avans talebi",
  subjectName: "Burak Yıldız",
};

describe("outbox delivery", () => {
  it("sends the e-mail with the panel link", async () => {
    const sendMail = vi.fn(async () => undefined);
    const d = await deliver(row, {
      sendMail,
      sendSms: null,
      panelUrl: "https://panel.motivera.app",
    });
    expect(d).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledWith("selin@kayatekstil.com.tr", "approval_requested", {
      recipientName: "Selin",
      flowName: "Avans talebi",
      subjectName: "Burak Yıldız",
      actionUrl: "https://panel.motivera.app/kaya-tekstil/onaylar",
    });
  });

  it("writes to the reader in their language, whatever the address", async () => {
    const mails: unknown[][] = [];
    const texts: string[] = [];
    const deps = {
      sendMail: async (...a: unknown[]) => void mails.push(a),
      sendSms: async (_to: string, text: string) => void texts.push(text),
      panelUrl: "https://p.test",
      apiUrl: "https://a.test",
      link: async () => "tok123",
    };
    await deliver({ ...row, locale: "de" }, deps);
    await deliver({ ...row, locale: "de", channel: "sms" }, deps);
    expect(mails[0]![3]).toEqual({ lang: "de" });
    expect(mails[0]![2]).toMatchObject({
      actionUrl: "https://a.test/v1/approval/tok123?lang=de",
    });
    expect(texts[0]).toContain("wartet auf Ihre Genehmigung");
    // The SMS links to the panel, which has its own language choice.
    expect(texts[0]).toContain("https://p.test/kaya-tekstil/onaylar");
  });

  it("puts the firm's logo on its people's mails only", async () => {
    const calls: unknown[][] = [];
    const sendMail = async (...a: unknown[]) => void calls.push(a);
    const logo = async () => ({ content: "aGk=", filename: "logo.png" });
    const base = { sendMail, sendSms: null, panelUrl: "https://p.test", logo };
    await deliver({ ...row, template: "chat_unread" }, base);
    await deliver({ ...row, template: "owner_offer" }, base);
    expect(calls[0]![3]).toEqual({ logo: await logo() });
    expect(calls[0]![2]).toMatchObject({ actionUrl: "https://p.test/kaya-tekstil/sohbet" });
    expect(calls[1]![3]).toBeUndefined();
  });

  it("links the approval page when a token exists, the panel otherwise", async () => {
    const calls: unknown[][] = [];
    const sendMail = async (...a: unknown[]) => void calls.push(a);
    const base = { sendMail, sendSms: null, panelUrl: "https://p.test", apiUrl: "https://a.test" };
    await deliver(row, { ...base, link: async () => "tok123" });
    expect(calls[0]?.[2]).toMatchObject({
      actionUrl: "https://a.test/v1/approval/tok123",
    });
    await deliver(row, { ...base, link: async () => null });
    expect(calls[1]?.[2]).toMatchObject({
      actionUrl: "https://p.test/kaya-tekstil/onaylar",
    });
  });

  it("links the saved report", async () => {
    const sendMail = vi.fn(async () => undefined);
    const report = { ...row, template: "report_ready", report: { id: "r1", name: "Aylık masraf" } };
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test" };
    expect(await deliver(report, deps)).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledWith("selin@kayatekstil.com.tr", "report_ready", {
      recipientName: "Selin",
      reportName: "Aylık masraf",
      actionUrl: "https://p.test/kaya-tekstil/raporlar?kayit=r1",
    });
  });

  it("names the firm in owner transfer mails", async () => {
    const sendMail = vi.fn(async () => undefined);
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test" };
    const mail = { ...row, template: "owner_offer", tenantName: "Kaya Tekstil" };
    expect(await deliver(mail, deps)).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledWith("selin@kayatekstil.com.tr", "owner_offer", {
      tenantName: "Kaya Tekstil",
      actionUrl: "https://p.test/kaya-tekstil/firma",
    });
  });

  it("links the firm's HQ page for the person who looks after it", async () => {
    const sendMail = vi.fn(async () => undefined);
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test", hqUrl: "https://hq.test" };
    const mail = { ...row, template: "tenant_assigned", tenantName: "Kaya Tekstil", firmId: "f1" };
    expect(await deliver(mail, deps)).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledWith("selin@kayatekstil.com.tr", "tenant_assigned", {
      tenantName: "Kaya Tekstil",
      actionUrl: "https://hq.test/firmalar/f1?bolum=takip",
    });
  });

  it("says which rule worked and why", async () => {
    const sendMail = vi.fn(async () => undefined);
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test", hqUrl: "https://hq.test" };
    const mail = { ...row, template: "automation_alert", tenantName: "Kaya Tekstil", firmId: "f1" };
    const rule = { name: "Denemeyi takip et", event: "trial_ending", threshold: 5 };
    expect(await deliver({ ...mail, rule }, deps)).toEqual({ ok: true });
    expect(sendMail).toHaveBeenCalledWith("selin@kayatekstil.com.tr", "automation_alert", {
      tenantName: "Kaya Tekstil",
      reason: "Denemenin bitmesine 5 günden az kaldı",
      ruleName: "Denemeyi takip et",
      actionUrl: "https://hq.test/firmalar/f1?bolum=takip",
    });
    expect(await deliver(mail, deps)).toMatchObject({ error: "no_rule", final: true });
  });

  it("sends what HQ wrote to the firm, with the way to its panel", async () => {
    const sendMail = vi.fn(async () => undefined);
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test", hqUrl: "https://hq.test" };
    const mail = { ...row, template: "firm_message" };
    const message = { subject: "Kurulumunuz", body: "Merhaba Selin" };
    expect(await deliver({ ...mail, message }, deps)).toEqual({ ok: true });
    const vars = { ...message, panelUrl: `https://p.test/${row.tenantSlug}/` };
    const to = "selin@kayatekstil.com.tr";
    expect(sendMail).toHaveBeenLastCalledWith(to, "firm_message", vars, {});
    const html = '<h1>{{konu}}</h1><p>{{metin}}</p><a href="{{panel}}">{{firma}}</a>';
    const designed = { ...message, body: "a\n<b>", html, name: "Selin", firm: "Kaya & Oğlu" };
    expect(await deliver({ ...mail, message: designed }, deps)).toEqual({ ok: true });
    expect(sendMail).toHaveBeenLastCalledWith(
      to,
      "firm_message",
      { ...vars, body: "a\n<b>" },
      {
        html: `<h1>Kurulumunuz</h1><p>a<br>&#60;b&#62;</p><a href="${vars.panelUrl}">Kaya &#38; Oğlu</a>`,
      },
    );
    expect(await deliver(mail, deps)).toMatchObject({ error: "no_message", final: true });
  });

  it("links a ticket in HQ for the team and in the panel for the firm", async () => {
    const calls: unknown[][] = [];
    const sendMail = async (...a: unknown[]) => void calls.push(a);
    const deps = { sendMail, sendSms: null, panelUrl: "https://p.test", hqUrl: "https://hq.test" };
    const ticket = { id: "t1", number: 1042, tenantName: "Kaya Tekstil" };
    for (const template of ["support_assigned", "support_reply"])
      expect(await deliver({ ...row, template, ticket }, deps)).toEqual({ ok: true });
    expect(calls.map((c) => c[2])).toEqual([
      {
        ticketNumber: "1042",
        tenantName: "Kaya Tekstil",
        actionUrl: "https://hq.test/destek/t1",
      },
      { ticketNumber: "1042", actionUrl: "https://p.test/kaya-tekstil/destek/t1" },
    ]);
    expect(await deliver({ ...row, template: "support_reply" }, deps)).toMatchObject({
      final: true,
    });
  });

  it("sends the SMS text", async () => {
    const sendSms = vi.fn(async () => undefined);
    await deliver(
      { ...row, channel: "sms" },
      { sendMail: null, sendSms, panelUrl: "https://p.test" },
    );
    expect(sendSms).toHaveBeenCalledWith(
      "+905550001122",
      'Motivera: Burak Yıldız için "Avans talebi" onayınızı bekliyor. https://p.test/kaya-tekstil/onaylar',
    );
  });

  it("fails for good on an unknown template or a missing address, retries provider errors", async () => {
    const deps = {
      sendMail: vi.fn(async () => Promise.reject(new Error("resend x: HTTP 500"))),
      sendSms: null,
      panelUrl: "https://p.test",
    };
    expect(await deliver({ ...row, template: "custom" }, deps)).toMatchObject({
      final: true,
      error: "unknown_template",
    });
    expect(await deliver({ ...row, toEmail: null }, deps)).toMatchObject({
      final: true,
      error: "no_address",
    });
    expect(await deliver(row, deps)).toEqual({
      ok: false,
      error: "resend x: HTTP 500",
      final: false,
    });
  });
});

describe("outbox cron", () => {
  const backend = (): OutboxBackend => ({
    claim: vi.fn(async () => [row]),
    finish: vi.fn(async () => undefined),
    link: vi.fn(async () => null),
    logo: vi.fn(async () => null),
    claimPush: vi.fn(async () => []),
    claimHooks: vi.fn(async () => []),
    finishHook: vi.fn(async () => true),
    uploadDocument: vi.fn(async () => undefined),
    removeDocument: vi.fn(async () => undefined),
    finishPushes: vi.fn(async () => undefined),
    pushKeyOk: vi.fn(async () => false),
    dropToken: vi.fn(async () => undefined),
    ran: vi.fn(async () => Promise.reject(new Error("no such function"))),
  });
  const run = (b: OutboxBackend, token: string) =>
    outboxRoutes(
      "s3cret",
      b,
      vi.fn(async () => undefined),
      null,
      "https://p.test",
      "",
      "",
    ).request("/outbox", { method: "POST", headers: { authorization: `Bearer ${token}` } });

  it("reports a finished run to HQ, and a failing report does not stop sending", async () => {
    const b = backend();
    const res = await run(b, "s3cret");
    expect(await res.json()).toEqual({ sent: 1, failed: 0 });
    expect(b.finish).toHaveBeenCalledWith("o1");
    expect(b.ran).toHaveBeenCalledWith({ sent: 1, failed: 0 });
  });

  it("reports nothing without the cron secret", async () => {
    const b = backend();
    expect((await run(b, "wrong")).status).toBe(401);
    expect(b.ran).not.toHaveBeenCalled();
  });
});
