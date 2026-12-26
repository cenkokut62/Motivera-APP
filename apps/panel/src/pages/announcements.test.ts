import { describe, expect, it } from "vitest";
import {
  BODY_MAX,
  asKind,
  defaultAck,
  draftProblem,
  percent,
  readSummary,
  safeUrl,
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
