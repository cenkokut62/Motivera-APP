import { describe as suite, expect, it } from "vitest";
import { describe } from "./notification-text";

suite("notification text", () => {
  it("names the flow and requester and opens the inbox for approvals", () => {
    expect(
      describe({
        kind: "approval_requested",
        data: { flow_name: "Avans", subject_name: "Burak Yıldız" },
      }),
    ).toEqual({ title: "Onayınızı bekliyor: Avans · Burak Yıldız", to: "onaylar" });
  });
  it("shows the firm's own words, and whose request it was to others", () => {
    const data = { flow_name: "Avans", subject_name: "Burak Yıldız", heading: "Ödeme cuma günü" };
    expect(
      describe({ kind: "flow_message", data: { ...data, text: "Hesabınıza.", own: true } }),
    ).toEqual({ title: "Ödeme cuma günü (Avans)", text: "Hesabınıza.", to: "talepler" });
    expect(describe({ kind: "flow_message", data }).title).toBe(
      "Ödeme cuma günü (Avans · Burak Yıldız)",
    );
  });
  it("says who took a request back and who congratulated", () => {
    expect(
      describe({
        kind: "request_withdrawn",
        data: { flow_name: "Avans", subject_name: "Burak Yıldız" },
      }),
    ).toEqual({ title: "Talep geri çekildi: Avans · Burak Yıldız", to: "onaylar" });
    expect(
      describe({
        kind: "congratulation",
        data: { subject_name: "Selin Koç", celebration: "birthday", message: "happy_birthday" },
      }),
    ).toEqual({ title: "Selin Koç sizi kutladı", text: "İyi ki doğdun", to: "" });
  });
  it("tells the requester the decision, and when the system made it", () => {
    expect(
      describe({ kind: "approval_decided", data: { flow_name: "Avans", decision: "rejected" } })
        .title,
    ).toBe("Avans talebiniz reddedildi");
    expect(
      describe({
        kind: "approval_decided",
        data: { flow_name: "Avans", decision: "approved", auto: true },
      }).title,
    ).toContain("otomatik");
  });
});

suite("notifications that open one item", () => {
  it("links the saved report and the checklist task", () => {
    expect(
      describe({ kind: "report_ready", data: { title: "Aylık masraf", report_id: "r1" } }),
    ).toEqual({
      title: "Raporunuz hazır: Aylık masraf",
      to: "raporlar?kayit=r1",
    });
    expect(describe({ kind: "checklist_comment", data: { run_id: "a", task_id: "b" } }).to).toBe(
      "surecler?gorev=b&liste=a",
    );
  });
});

suite("exception notifications", () => {
  it("offers an exception and explains an expired one", () => {
    expect(describe({ kind: "exception_offered", data: { flow_name: "Avans" } })).toEqual({
      title: "Avans talebiniz şartlara uymuyor. İstisna isteyebilir ya da vazgeçebilirsiniz",
      to: "talepler",
    });
    expect(
      describe({ kind: "exception_offered", data: { flow_name: "Avans talebi" } }).title,
    ).toMatch(/^Avans talebiniz şartlara/);
    expect(
      describe({ kind: "rules_rejected", data: { flow_name: "Avans", expired: true } }).title,
    ).toContain("istisna kararı verilmediği");
  });

  it("tells who is deleting their account, until when, and opens the card", () => {
    const n = describe({
      kind: "account_deletion",
      data: {
        subject_name: "Burak Yıldız",
        subject_id: "e1",
        delete_after: "2026-12-30T12:00:00Z",
      },
    });
    expect(n.title).toBe("Hesabını siliyor: Burak Yıldız");
    expect(n.text).toContain("30 Aralık");
    expect(n.to).toBe("personel/e1");
  });
});
