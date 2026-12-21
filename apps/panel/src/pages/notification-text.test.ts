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

suite("exception notifications", () => {
  it("offers an exception and explains an expired one", () => {
    expect(describe({ kind: "exception_offered", data: { flow_name: "Avans" } }).to).toBe(
      "talepler",
    );
    expect(
      describe({ kind: "rules_rejected", data: { flow_name: "Avans", expired: true } }).title,
    ).toContain("istisna kararı verilmediği");
  });
});
