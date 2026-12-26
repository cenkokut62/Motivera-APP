import { describe, expect, it, vi } from "vitest";
import { createPusher, pushText, sendAll } from "./push";
import type { SendPush } from "./push";
import {
  type OutboxBackend,
  type PushRow,
  deliverPushes,
  outboxRoutes,
  pushDrain,
} from "./routes/outbox";

const row: PushRow = {
  id: "p1",
  kind: "approval_decided",
  decision: "approved",
  tokens: ["ExponentPushToken[aaaaaaaaaa]", "ExponentPushToken[bbbbbbbbbb]"],
  tenantSlug: "kaya-tekstil",
  runId: "r1",
  flowName: "Avans talebi",
};

const deliverPush = async (r: PushRow, deps: Parameters<typeof deliverPushes>[1]) =>
  (await deliverPushes([r], deps))[0];

describe("push", () => {
  it("words the lock screen without a person or a value", () => {
    expect(pushText("approval_decided", "Avans talebi", { decision: "rejected" })).toEqual([
      "Talebiniz reddedildi",
      "Avans talebi",
    ]);
    expect(pushText("test", "x", {})?.[0]).toBe("Deneme bildirimi");
    expect(pushText("announcement", "Toplantı", {})).toEqual(["Yeni duyuru", "Toplantı"]);
    expect(pushText("announcement_reminder", "Toplantı", {})).toEqual([
      "Duyuru hatırlatması",
      "Toplantı",
    ]);
    expect(pushText("document_reminder", "El Kitabı", {})).toEqual([
      "Okumanız gereken evrak (hatırlatma)",
      "El Kitabı",
    ]);
    expect(pushText("checklist_task", "3 görev", {})).toEqual([
      "Size yeni görev atandı",
      "3 görev",
    ]);
    expect(pushText("checklist_overdue", "2 görev", {})).toEqual([
      "Geciken görevleriniz var",
      "2 görev",
    ]);
    expect(pushText("report_ready", "Burak Yıldız masrafları", {})?.join()).not.toContain("Burak");
    expect(pushText("support_session", "", {})?.[0]).toBe("Destek ekibi panelinize girdi");
    expect(pushText("checklist_comment", "Yeni yorum", {})).toEqual([
      "Bir süreç görevine yorum yazıldı",
      "Yeni yorum",
    ]);
    expect(pushText("document_ack", "El Kitabı", {})).toEqual([
      "Okumanız gereken evrak",
      "El Kitabı",
    ]);
    expect(pushText("asset_assigned", "Dizüstü", {})).toEqual(["Size zimmet verildi", "Dizüstü"]);
    expect(pushText("celebration", "hire", {})?.[1]).toBe(
      "Aramıza yeni katılan çalışma arkadaşlarınız var",
    );
    expect(pushText("request_withdrawn", "Avans talebi", {})).toEqual([
      "Onayınızı bekleyen talep geri çekildi",
      "Avans talebi",
    ]);
    expect(pushText("congratulation", "Talep", {})?.[0]).toBe("Yeni tebrikleriniz var");
    expect(pushText("flow_message", "Avans talebi", { own: true })).toEqual([
      "Talebinizle ilgili mesaj var",
      "Avans talebi: mesajı uygulamada okuyun",
    ]);
    expect(pushText("flow_message", "Avans talebi", { own: false })?.[0]).toBe(
      "Bir taleple ilgili mesaj var",
    );
    expect(pushText("exception_offered", "Avans talebi", {})).toEqual([
      "Talebiniz şartlara uymuyor",
      "Avans talebi: istisna isteyebilir ya da vazgeçebilirsiniz",
    ]);
    expect(pushText("nope", "x", {})).toBeNull();
  });

  it("sends to every device and drops dead tokens", async () => {
    const sendPush = vi.fn(async () => ["ok", "dead"]);
    const dropToken = vi.fn(async () => undefined);
    expect(await deliverPush(row, { sendPush, dropToken })).toEqual({ ok: true });
    expect(dropToken).toHaveBeenCalledWith("ExponentPushToken[bbbbbbbbbb]");
  });

  it("tells the app which announcement or policy a push opens", async () => {
    const sendPush = vi.fn<SendPush>(async () => ["ok", "ok"]);
    await deliverPush(
      { ...row, kind: "announcement", announcementId: "a-1" },
      { sendPush, dropToken: vi.fn() },
    );
    expect(sendPush.mock.calls[0]?.[0][0]?.data).toMatchObject({ announcementId: "a-1" });
    await deliverPush(
      { ...row, kind: "policy_published", flowName: "Avans Yönetmeliği", policyId: "p-1" },
      { sendPush, dropToken: vi.fn() },
    );
    expect(sendPush.mock.calls[1]?.[0][0]).toMatchObject({
      title: "Yönetmelik yayınlandı",
      body: "Avans Yönetmeliği",
      data: { kind: "policy_published", policyId: "p-1" },
    });
    await deliverPush(
      { ...row, kind: "policy_reminder", flowName: "Avans Yönetmeliği", policyId: "p-1" },
      { sendPush, dropToken: vi.fn() },
    );
    expect(sendPush.mock.calls[2]?.[0][0]).toMatchObject({
      title: "Onayınızı bekleyen bir yönetmelik var",
      body: "Avans Yönetmeliği",
      data: { kind: "policy_reminder", policyId: "p-1" },
    });
  });

  it("tells the app which task a comment push opens", async () => {
    const sendPush = vi.fn<SendPush>(async () => ["ok", "ok"]);
    await deliverPush(
      { ...row, kind: "checklist_comment", taskId: "t-1" },
      { sendPush, dropToken: vi.fn() },
    );
    expect(sendPush.mock.calls[0]?.[0][0]?.data).toMatchObject({ taskId: "t-1" });
  });

  it("names the firm by its permanent id and by its address", async () => {
    const sendPush = vi.fn<SendPush>(async () => ["ok", "ok"]);
    await deliverPush({ ...row, tenantId: "f-1" }, { sendPush, dropToken: vi.fn() });
    expect(sendPush.mock.calls[0]?.[0][0]?.data).toMatchObject({
      tenantId: "f-1",
      tenant: "kaya-tekstil",
    });
  });

  it("retries on another error, finishes when there is no device", async () => {
    const dropToken = vi.fn(async () => undefined);
    const bad = await deliverPush(row, {
      sendPush: async () => ["MessageRateExceeded", "ok"],
      dropToken,
    });
    expect(bad).toEqual({ ok: false, error: "MessageRateExceeded", final: false });
    expect(await deliverPush({ ...row, tokens: [] }, { sendPush: null, dropToken })).toEqual({
      ok: true,
    });
  });
});

describe("push queue", () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...row, id: `p${i}`, tokens: [`t${i}`] }));
  const backend = (queue: PushRow[]): OutboxBackend => ({
    claim: vi.fn(async () => []),
    finish: vi.fn(async () => undefined),
    link: vi.fn(async () => null),
    logo: vi.fn(async () => null),
    claimPush: vi.fn(async (n) => queue.splice(0, n)),
    finishPushes: vi.fn(async () => undefined),
    pushKeyOk: vi.fn(async (k) => k === "a".repeat(64)),
    claimHooks: vi.fn(async () => []),
    finishHook: vi.fn(async () => true),
    uploadDocument: vi.fn(async () => undefined),
    removeDocument: vi.fn(async () => undefined),
    dropToken: vi.fn(async () => undefined),
    ran: vi.fn(async () => undefined),
  });
  const ok = () => vi.fn<SendPush>(async (m) => m.map(() => "ok"));
  const app = (b: OutboxBackend, sendPush: SendPush) =>
    outboxRoutes("s3cret", b, null, null, "", "", "", sendPush);
  const post = (path: string, token: string) =>
    [path, { method: "POST", headers: { authorization: `Bearer ${token}` } }] as const;

  it("sends an announcement to 250 people in one run, 100 per request", async () => {
    const b = backend(rows(250));
    const sendPush = ok();
    expect(await pushDrain(b, sendPush)()).toEqual({ sent: 250, failed: 0 });
    expect(sendPush.mock.calls.map((c) => c[0].length)).toEqual([100, 100, 50]);
    expect(b.finish).not.toHaveBeenCalled();
  });

  it("looks once more when a push is queued during a run", async () => {
    const queue = rows(1);
    const b = backend(queue);
    const drain = pushDrain(b, async (m) => {
      if (m[0]!.to === "t0") {
        queue.push({ ...row, id: "late", tokens: ["late"] });
        void drain();
      }
      return m.map(() => "ok");
    });
    expect(await drain()).toEqual({ sent: 2, failed: 0 });
    expect(await drain()).toEqual({ sent: 0, failed: 0 });
  });

  it("retries only the row that failed", async () => {
    const b = backend(rows(2));
    await pushDrain(b, async () => ["ok", "MessageRateExceeded"])();
    expect(b.finishPushes).toHaveBeenCalledWith(["p0"]);
    expect(b.finish).toHaveBeenCalledExactlyOnceWith("p1", "MessageRateExceeded", false);
  });

  it("a run that broke does not block the next one", async () => {
    const b = backend(rows(1));
    vi.mocked(b.claimPush).mockRejectedValueOnce(new Error("db down"));
    const drain = pushDrain(b, ok());
    await expect(drain()).rejects.toThrow("db down");
    expect(await drain()).toEqual({ sent: 1, failed: 0 });
  });

  it("one refused token does not stop the others; an outage fails the batch once", async () => {
    const messages = rows(5).map((r) => ({ to: r.tokens[0]!, title: "", body: "", data: {} }));
    const picky: SendPush = async (m) => {
      if (m.some((x) => x.to === "t3")) throw new Error("expo push: HTTP 400");
      return m.map(() => "ok");
    };
    expect(await sendAll(picky, messages)).toEqual(["ok", "ok", "ok", "expo push: HTTP 400", "ok"]);
    const down = vi.fn<SendPush>(async () => Promise.reject(new Error("expo push: HTTP 503")));
    expect(new Set(await sendAll(down, messages))).toEqual(new Set(["expo push: HTTP 503"]));
    expect(down).toHaveBeenCalledOnce();
  });

  it("the database's call starts a run; any other key does not", async () => {
    const b = backend(rows(1));
    const sendPush = ok();
    const a = app(b, sendPush);
    expect((await a.request(...post("/push", "b".repeat(64)))).status).toBe(401);
    expect((await a.request(...post("/push", "s3cret"))).status).toBe(401);
    expect(b.claimPush).not.toHaveBeenCalled();
    expect((await a.request(...post("/push", "a".repeat(64)))).status).toBe(202);
    await vi.waitFor(() => expect(b.finishPushes).toHaveBeenCalledWith(["p0"]));
    expect(b.claim).not.toHaveBeenCalled();
  });

  it("the minute cron still sends pushes", async () => {
    const b = backend(rows(3));
    const res = await app(b, ok()).request(...post("/outbox", "s3cret"));
    expect(await res.json()).toEqual({ sent: 3, failed: 0 });
  });

  it("asks for a delivery that wakes a sleeping phone", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ status: "ok" }] })));
    await createPusher(undefined)!([{ to: "t", title: "", body: "", data: {} }]);
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)[0].priority).toBe("high");
    expect(fetch.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
    fetch.mockRestore();
  });
});

it("writes a push in the reader's language, keeping the firm's own words", () => {
  expect(pushText("approval_escalated", "Avans talebi", {}, "de")).toEqual([
    "Eine Genehmigung wurde an Sie übergeben",
    "Avans talebi: die vorherige Person hat nicht rechtzeitig entschieden",
  ]);
  expect(pushText("checklist_overdue", "2 görev", {}, "en")).toEqual([
    "You have overdue tasks",
    "2 task(s)",
  ]);
  expect(pushText("test", "x", {}, "it")?.[0]).toBe("Deneme bildirimi");
});
