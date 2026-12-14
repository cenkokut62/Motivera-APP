import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { LifecycleBackend, TenantNotice } from "./cron";

const trial: TenantNotice = {
  tenantId: "t1",
  tenantName: "Kaya Tekstil",
  slug: "kaya-tekstil",
  ownerEmail: "ayse.kaya@kayatekstil.com.tr",
  kind: "trial",
  ref: "2026-12-28T09:00:00Z",
  day: 11,
  deadline: "2026-12-28T09:00:00Z",
};
const locked: TenantNotice = {
  ...trial,
  tenantId: "t2",
  slug: "ege-gida",
  kind: "locked",
  day: 15,
  deadline: "2027-01-13T09:00:00Z",
};

function setup(sendMail = vi.fn(async () => undefined)) {
  const lifecycle: LifecycleBackend = {
    claim: vi.fn(async () => [trial, locked]),
    release: vi.fn(async () => undefined),
  };
  const app = createApp({
    signup: null,
    auth: null,
    members: null,
    lifecycle,
    cronSecret: "cron-test-secret",
    sendMail,
    sendSms: null,
    allowedOrigins: [],
    panelUrl: "https://panel.motivera.app",
  });
  const run = (token?: string) =>
    app.request("/v1/cron/lifecycle", {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  return { run, lifecycle, sendMail };
}

describe("lifecycle cron", () => {
  it("needs the cron secret", async () => {
    const { run, lifecycle } = setup();
    expect((await run()).status).toBe(401);
    expect((await run("wrong")).status).toBe(401);
    expect(lifecycle.claim).not.toHaveBeenCalled();
  });

  it("sends trial and locked reminders to the owner", async () => {
    const { run, sendMail } = setup();
    const res = await run("cron-test-secret");
    expect(await res.json()).toEqual({ sent: 2, failed: 0 });
    expect(sendMail).toHaveBeenCalledWith("ayse.kaya@kayatekstil.com.tr", "trial_reminder", {
      tenantName: "Kaya Tekstil",
      daysLeft: "4",
      endDate: "28 Aralık 2026",
      billingUrl: "https://panel.motivera.app/kaya-tekstil/abonelik",
    });
    expect(sendMail).toHaveBeenCalledWith("ayse.kaya@kayatekstil.com.tr", "locked_reminder", {
      tenantName: "Kaya Tekstil",
      queueDate: "13 Ocak 2027",
      billingUrl: "https://panel.motivera.app/ege-gida/abonelik",
    });
  });

  it("gives a reminder back when sending fails", async () => {
    const { run, lifecycle } = setup(vi.fn(async () => Promise.reject(new Error("resend 500"))));
    expect(await (await run("cron-test-secret")).json()).toEqual({ sent: 0, failed: 2 });
    expect(lifecycle.release).toHaveBeenCalledTimes(2);
  });
});
