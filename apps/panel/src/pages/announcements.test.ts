import { describe, expect, it } from "vitest";
import {
  BODY_MAX,
  asKind,
  defaultAck,
  draftProblem,
  percent,
  readSummary,
  safeUrl,
  departmentStats,
  readTimeline,
  readingMinutes,
} from "./announcements";

describe("announcements", () => {
  it("summarises reads and confirmations", () => {
    expect(readSummary({ recipients: 40, read: 12, acked: 5, require_ack: true })).toBe(
      "12 / 40 okudu · 5 onayladı",
    );
    expect(readSummary({ recipients: 0, read: 0, acked: 0, require_ack: false })).toBe("");
  });
  it("asks for what a draft lacks", () => {
    const d = {
      title: "A",
      body: "B",
      audience: "departments" as const,
      targets: [],
    };
    expect(draftProblem(d)).toBe("En az bir bölüm seçin");
    expect(draftProblem({ ...d, audience: "all" })).toBeNull();
    expect(draftProblem({ ...d, title: " " })).toBe("Başlık yazın");
  });
  it("asks for a complete poll", () => {
    const d = { title: "A", body: "B", audience: "all" as const, targets: [] };
    const poll = {
      question: "Hangi gün?",
      options: ["Salı", "Cuma"],
      multiple: false,
      anonymous: true,
    };
    expect(draftProblem({ ...d, poll })).toBeNull();
    expect(draftProblem({ ...d, poll: { ...poll, question: " " } })).toBe("Anket sorusunu yazın");
    expect(draftProblem({ ...d, poll: { ...poll, options: ["Salı", " "] } })).toContain("Boş");
    expect(draftProblem({ ...d, poll: { ...poll, options: ["Salı", "Salı "] } })).toContain(
      "farklı",
    );
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBe(0);
  });
  it("falls back to the general cover and asks confirmation for policy and urgent notices", () => {
    expect(asKind("urgent")).toBe("urgent");
    expect(asKind("nope")).toBe("general");
    expect(asKind(undefined)).toBe("general");
    expect(defaultAck("policy")).toBe(true);
    expect(defaultAck("birthday")).toBe(false);
  });
  it("allows only web and mail links", () => {
    expect(safeUrl("motivera.app")).toBe("https://motivera.app");
    expect(safeUrl("http://a.co/x?y=1")).toBe("http://a.co/x?y=1");
    expect(safeUrl("mailto:ik@firma.com")).toBe("mailto:ik@firma.com");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("bir iki")).toBeNull();
    expect(safeUrl("  ")).toBeNull();
  });
  it("limits the text length", () => {
    const d = {
      title: "A",
      body: "x".repeat(BODY_MAX + 1),
      audience: "all" as const,
      targets: [],
    };
    expect(draftProblem(d)).toContain("5.000");
  });
});

describe("report figures", () => {
  const row = (department: string | null, read_at: string | null, late = false) => ({
    employee_id: department + String(read_at) + late,
    full_name: "Elif Demir",
    read_at,
    acked_at: null,
    late,
    department,
  });
  const rows = [
    row("Satış", "2026-12-01T09:10:00Z"),
    row("Satış", null),
    row("Depo", "2026-12-01T12:00:00Z"),
    row("Depo", "2026-12-01T12:00:00Z", true),
  ];

  it("counts departments without late joiners, best first", () => {
    expect(departmentStats(rows).map((d) => [d.name, d.read, d.total, d.share])).toEqual([
      ["Depo", 1, 1, 100],
      ["Satış", 1, 2, 50],
    ]);
  });

  it("piles up reads after publishing and ends now", () => {
    const line = readTimeline(rows, "2026-12-01T09:00:00Z", Date.parse("2026-12-01T14:00:00Z"));
    expect(line.map((p) => p.read)).toEqual([1, 1, 1, 2, 2]);
    expect(line.at(-1)!.after).toBe(5 * 3_600_000);
  });

  it("reads at least a minute", () => {
    expect(readingMinutes("kısa")).toBe(1);
    expect(readingMinutes("söz ".repeat(400))).toBe(3);
  });
});
