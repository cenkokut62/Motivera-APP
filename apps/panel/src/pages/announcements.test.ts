import { describe, expect, it } from "vitest";
import { asKind, defaultAck, draftProblem, readSummary } from "./announcements";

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
      departments: [],
      employees: [],
    };
    expect(draftProblem(d)).toBe("En az bir bölüm seçin");
    expect(draftProblem({ ...d, audience: "all" })).toBeNull();
    expect(draftProblem({ ...d, title: " " })).toBe("Başlık yazın");
  });
  it("falls back to the general cover and asks confirmation for policy and urgent notices", () => {
    expect(asKind("urgent")).toBe("urgent");
    expect(asKind("nope")).toBe("general");
    expect(asKind(undefined)).toBe("general");
    expect(defaultAck("policy")).toBe(true);
    expect(defaultAck("birthday")).toBe(false);
  });
});
