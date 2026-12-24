import { describe, expect, it, vi } from "vitest";
import { pushText } from "./push";
import type { SendPush } from "./push";
import { type PushRow, deliverPush } from "./routes/outbox";

const row: PushRow = {
  id: "p1",
  kind: "approval_decided",
  decision: "approved",
  tokens: ["ExponentPushToken[aaaaaaaaaa]", "ExponentPushToken[bbbbbbbbbb]"],
  tenantSlug: "kaya-tekstil",
  runId: "r1",
  flowName: "Avans talebi",
};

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
    expect(pushText("flow_message", "Avans talebi", {})).toEqual([
      "Yeni bildiriminiz var",
      "Avans talebi",
    ]);
    expect(pushText("nope", "x", {})).toBeNull();
  });

  it("sends to every device and drops dead tokens", async () => {
    const sendPush = vi.fn(async () => ["ok", "dead"]);
    const dropToken = vi.fn(async () => undefined);
    expect(await deliverPush(row, { sendPush, dropToken })).toEqual({ ok: true });
    expect(dropToken).toHaveBeenCalledWith("ExponentPushToken[bbbbbbbbbb]");
  });

  it("tells the app which announcement a push opens", async () => {
    const sendPush = vi.fn<SendPush>(async () => ["ok", "ok"]);
    await deliverPush(
      { ...row, kind: "announcement", announcementId: "a-1" },
      { sendPush, dropToken: vi.fn() },
    );
    expect(sendPush.mock.calls[0]?.[0][0]?.data).toMatchObject({ announcementId: "a-1" });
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
