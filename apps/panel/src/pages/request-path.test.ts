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
  const pending = { name: "Selin Koç", status: "pending", auto: false };

  it("shows who decides now and what is ahead", () => {
    const steps = pathSteps([started], [pending], [[{ kind: "top_manager" }]]);
    expect(steps.map((s) => s.state)).toEqual(["done", "now", "next"]);
    expect(steps[2]!.title).toBe("En üst yönetici");
  });

  it("has no steps ahead once the request is over", () => {
    const steps = pathSteps(
      [started, ev("finished", "2026-12-02T09:00:00Z")],
      [{ ...pending, status: "approved" }],
      [[{ kind: "manager" }]],
    );
    expect(steps.map((s) => [s.title, s.detail])).toEqual([
      ["Burak Yıldız", "Talep gönderildi"],
      ["Selin Koç", "Onayladı"],
    ]);
  });
});

describe("textOf", () => {
  it("reads money, dates and people by their field type", () => {
    const context = {
      fields: [
        { key: "tutar", type: "money" },
        { key: "vekil", type: "person" },
      ],
      people: { p1: "Can Öztürk" },
    };
    expect(textOf(1500, "tutar", context)).toContain("1.500,00");
    expect(textOf("p1", "vekil", context)).toBe("Can Öztürk");
    expect(textOf("2027-01-02")).toBe("02.01.2027");
  });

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
