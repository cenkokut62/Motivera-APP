import { describe, expect, it } from "vitest";
import { calendarFile, pathSteps, textOf } from "./request-path";
import type { TimelineEvent } from "./request-timeline";

const ev = (kind: string, at: string, actor_name: string | null = null): TimelineEvent => ({
  kind,
  at,
  actor_name,
  detail: null,
});

describe("pathSteps", () => {
  const started = ev("started", "2026-12-01T09:00:00Z", "Burak Yıldız");
  const asked = ev("approval_requested", "2026-12-01T09:00:00Z", "Selin Koç");

  it("shows who decides now and what is ahead", () => {
    const steps = pathSteps([started, asked], [[{ kind: "top_manager" }]]);
    expect(steps.map((s) => s.state)).toEqual(["done", "now", "next"]);
    expect(steps[2]!.title).toBe("En üst yönetici");
  });

  it("drops unanswered approvers once the request is over", () => {
    const other = ev("approval_requested", "2026-12-01T09:00:00Z", "Kemal Arslan");
    const steps = pathSteps(
      [
        started,
        asked,
        other,
        ev("approval_approved", "2026-12-02T09:00:00Z", "Selin Koç"),
        ev("finished", "2026-12-02T09:00:00Z"),
      ],
      [[{ kind: "manager" }]],
    );
    expect(steps.map((s) => [s.title, s.detail])).toEqual([
      ["Burak Yıldız", "Talep gönderildi"],
      ["Selin Koç", "Onayladı"],
    ]);
  });
});

describe("textOf", () => {
  it("prints a date range and a file without its path", () => {
    expect(textOf({ from: "2027-01-02", to: "2027-01-06" })).toBe("02.01.2027 – 06.01.2027");
    const id = "00000000-0000-4000-a000-000000000001";
    expect(textOf(`${id}/${id}/${id}.pdf`)).toBe("Ekli dosya");
  });
});

describe("calendarFile", () => {
  it("ends the day after the last day and escapes the title", () => {
    const ics = calendarFile("x", "İzin, yıllık", "2027-01-30", "2027-01-31");
    expect(ics).toContain("DTEND;VALUE=DATE:20270201");
    expect(ics).toContain("SUMMARY:İzin\\, yıllık");
  });
});
