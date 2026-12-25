import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Polar } from "../polar";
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

function setup(sendMail = vi.fn(async () => undefined), polar: Polar | null = null) {
  const sendSms = vi.fn(async () => undefined);
  const lifecycle: LifecycleBackend = {
    claim: vi.fn(async () => [trial, locked]),
    release: vi.fn(async () => undefined),
    seatDrift: vi.fn(async () => [
      { tenantId: "t1", subscriptionId: "sub_1", seats: 12, interval: "month" as const },
      { tenantId: "t3", subscriptionId: "sub_3", seats: 5, interval: "year" as const },
    ]),
    ran: vi.fn(async () => undefined),
    removeAnonymizedFiles: vi.fn(async () => 3),
    dueAccounts: vi.fn(async () => []),
    deleteAccount: vi.fn(async () => undefined),
    rateDays: vi.fn(async () => []),
    saveRates: vi.fn(async () => undefined),
    dueLists: vi.fn(async () => []),
    saveList: vi.fn(async () => undefined),
    listFailed: vi.fn(async () => undefined),
  };
  const updateRates = vi.fn(async () => 2);
  const updateLists = vi.fn(async () => ({ updated: 1, failed: 0 }));
  const app = createApp({
    signup: null,
    auth: null,
    lifecycle,
    updateRates,
    updateLists,
    cronSecret: "cron-test-secret",
    sendMail,
    polar,
    sendSms,
    allowedOrigins: [],
    panelUrl: "https://panel.motivera.app",
  });
  const run = (token?: string) =>
    app.request("/v1/cron/lifecycle", {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  return { run, lifecycle, sendMail, sendSms, updateRates, updateLists };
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
    expect(await res.json()).toEqual({
      sent: 2,
      failed: 0,
      seats: { updated: 0, failed: 0 },
      filesRemoved: 3,
      accounts: { deleted: 0, failed: 0 },
      rateDays: 2,
      lists: { updated: 1, failed: 0 },
    });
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

  it("tells the owner about a transfer that ends or is due", async () => {
    const { run, lifecycle, sendMail } = setup();
    vi.mocked(lifecycle.claim).mockResolvedValue([
      { ...trial, kind: "transfer", day: 7 },
      { ...trial, kind: "transfer_due", day: 0, deadline: "2027-01-04T09:00:00Z" },
    ]);
    await run("cron-test-secret");
    const billingUrl = "https://panel.motivera.app/kaya-tekstil/abonelik";
    expect(sendMail).toHaveBeenCalledWith(trial.ownerEmail, "transfer_reminder", {
      tenantName: "Kaya Tekstil",
      daysLeft: "7",
      endDate: "28 Aralık 2026",
      billingUrl,
    });
    expect(sendMail).toHaveBeenCalledWith(trial.ownerEmail, "transfer_due", {
      tenantName: "Kaya Tekstil",
      lockDate: "4 Ocak 2027",
      billingUrl,
    });
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("gives a reminder back when sending fails", async () => {
    const { run, lifecycle } = setup(vi.fn(async () => Promise.reject(new Error("resend 500"))));
    expect(await (await run("cron-test-secret")).json()).toEqual({
      sent: 0,
      failed: 2,
      seats: { updated: 0, failed: 0 },
      filesRemoved: 3,
      accounts: { deleted: 0, failed: 0 },
      rateDays: 2,
      lists: { updated: 1, failed: 0 },
    });
    expect(lifecycle.release).toHaveBeenCalledTimes(2);
  });

  it("reports the run to HQ, and still answers when that fails", async () => {
    const { run, lifecycle } = setup();
    vi.mocked(lifecycle.ran).mockRejectedValue(new Error("no such function"));
    const res = await run("cron-test-secret");
    expect(res.status).toBe(200);
    expect(lifecycle.ran).toHaveBeenCalledWith(await res.json());
  });

  it("deletes due accounts and tells the people, by SMS without an e-mail; one failure stops nothing else", async () => {
    const { run, lifecycle, sendMail, sendSms } = setup();
    const a = {
      userId: "u1",
      email: "burak@kayatekstil.com.tr",
      phone: "905321112233",
      avatars: ["t1/e1.webp"],
    };
    vi.mocked(lifecycle.dueAccounts).mockResolvedValue([
      { ...a, userId: "u0", email: "selin@kayatekstil.com.tr" },
      a,
      { userId: "u2", email: null, phone: "905321234567", avatars: [] },
    ]);
    vi.mocked(lifecycle.deleteAccount).mockRejectedValueOnce(new Error("auth 500"));
    expect(await (await run("cron-test-secret")).json()).toMatchObject({
      accounts: { deleted: 2, failed: 1 },
      rateDays: 2,
    });
    const mails = vi.mocked(sendMail).mock.calls as unknown as [string, string][];
    expect(mails.filter((m) => m[1] === "account_deleted").map((m) => m[0])).toEqual([a.email]);
    const texts = vi.mocked(sendSms).mock.calls as unknown as [string, string][];
    expect(texts.map((t) => t[0])).toEqual(["+905321234567"]);
  });

  it("still answers when the due accounts cannot be read", async () => {
    const { run, lifecycle } = setup();
    vi.mocked(lifecycle.dueAccounts).mockRejectedValue(new Error("no such function"));
    const res = await run("cron-test-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ accounts: { deleted: 0, failed: 1 }, rateDays: 2 });
  });

  it("still answers when deleting files fails", async () => {
    const { run, lifecycle } = setup();
    vi.mocked(lifecycle.removeAnonymizedFiles).mockRejectedValue(new Error("storage 500"));
    const res = await run("cron-test-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sent: 2, filesRemoved: null });
  });

  it("still answers when the exchange rates cannot be read", async () => {
    const { run, updateRates } = setup();
    updateRates.mockRejectedValue(new Error("tcmb 2026-12-22: 503"));
    expect(await (await run("cron-test-secret")).json()).toMatchObject({
      sent: 2,
      rateDays: null,
    });
  });

  it("still answers when the due lists cannot be read", async () => {
    const { run, updateLists } = setup();
    updateLists.mockRejectedValue(new Error("no such function"));
    expect(await (await run("cron-test-secret")).json()).toMatchObject({ sent: 2, lists: null });
  });

  it("sets the active staff count as Polar seats, one failure does not stop the rest", async () => {
    const updateSeats = vi.fn(async (id: string) => {
      if (id === "sub_3") throw new Error("polar PATCH subscriptions: 403");
    });
    const { run } = setup(undefined, { updateSeats } as unknown as Polar);
    const res = await run("cron-test-secret");
    expect(await res.json()).toMatchObject({ seats: { updated: 1, failed: 1 } });
    expect(updateSeats).toHaveBeenCalledWith("sub_1", 12, "prorate");
    expect(updateSeats).toHaveBeenCalledWith("sub_3", 5, "invoice");
  });
});
