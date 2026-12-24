import { describe, expect, it } from "vitest";
import { type TimelineEvent, timelineText } from "./request-timeline";

const ev = (kind: string, actor_name: string | null = null, detail: TimelineEvent["detail"] = {}) =>
  ({ at: "2026-12-22T09:00:00Z", kind, actor_name, detail }) satisfies TimelineEvent;

describe("timelineText", () => {
  it("names the approver and the automatic decision", () => {
    expect(timelineText(ev("approval_requested", "Selin Koç"))).toBe("Onay bekleniyor: Selin Koç");
    expect(timelineText(ev("approval_approved", "Selin Koç", { auto: true }))).toContain(
      "kendiliğinden",
    );
  });
  it("lists the rules that failed", () => {
    expect(
      timelineText(ev("rules_failed", null, { violations: [{ label: "A" }, { label: "B" }] })),
    ).toBe("Sağlanmayan şart: A, B");
  });
  it("says how it ended", () => {
    expect(timelineText(ev("finished", null, { status: "completed", outcome: "rejected" }))).toBe(
      "Talep reddedildi",
    );
    expect(timelineText(ev("finished", null, { status: "failed", outcome: null }))).toContain(
      "sorun",
    );
    expect(timelineText(ev("finished", null, { status: "cancelled", outcome: null }))).toBe(
      "Talep geri çekildi",
    );
  });
});
