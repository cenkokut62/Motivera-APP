import { describe, expect, it, vi } from "vitest";
import { type OutboxRow, deliver } from "./outbox";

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
