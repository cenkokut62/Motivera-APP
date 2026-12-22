import { describe, expect, it } from "vitest";
import {
  type ChatMessage,
  dayLabel,
  eventText,
  fileProblem,
  linkParts,
  mergeLatest,
  micros,
} from "./chat-format";

const msg = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: String(n),
  author_id: "a",
  author_name: "Ayşe Demir",
  body: `m${n}`,
  event: null,
  event_name: null,
  created_at: `2026-12-22T10:00:00.${String(n).padStart(6, "0")}+00:00`,
  edited_at: null,
  deleted: false,
  reply: null,
  files: null,
  ...over,
});

describe("chat format", () => {
  it("compares timestamps by microsecond, also with trimmed digits", () => {
    expect(micros("2026-12-22T10:00:00.12+00:00")).toBe(micros("2026-12-22T10:00:00.120000+00:00"));
    expect(micros("2026-12-22T10:00:00.120001+00:00")).toBeGreaterThan(
      micros("2026-12-22T10:00:00.12+00:00"),
    );
    expect(micros("2026-12-22T10:00:01+00:00") - micros("2026-12-22T10:00:00+00:00")).toBe(1e6);
  });

  it("merges a fresh page without losing older messages", () => {
    const old = [msg(1), msg(2), msg(3)];
    const page = [msg(4), msg(3, { body: "düzeltildi" })];
    expect(mergeLatest(old, page, 50).map((m) => m.body)).toEqual(["m1", "m2", "düzeltildi", "m4"]);
  });

  it("starts again when messages in between are missing", () => {
    expect(mergeLatest([msg(1)], [msg(9), msg(8)], 2).map((m) => m.id)).toEqual(["8", "9"]);
  });

  it("links web addresses only, without the closing punctuation", () => {
    expect(linkParts("Bak: https://motivera.app/a. javascript:alert(1)")).toEqual([
      { text: "Bak: " },
      { text: "https://motivera.app/a", href: "https://motivera.app/a" },
      { text: ". javascript:alert(1)" },
    ]);
  });

  it("refuses unknown types and large files", () => {
    expect(fileProblem({ name: "liste.PDF", size: 10 })).toBeNull();
    expect(fileProblem({ name: "kur.exe", size: 10 })).toContain("gönderilemez");
    expect(fileProblem({ name: "a.pdf", size: 21 * 1024 * 1024 })).toContain("20 MB");
  });

  it("writes group events for the reader", () => {
    const added = msg(1, { event: "added", event_name: "Burak Yıldız" });
    expect(eventText(added, true)).toBe("Siz gruba eklediniz: Burak Yıldız");
    expect(eventText(added, false)).toBe("Ayşe Demir gruba ekledi: Burak Yıldız");
    expect(eventText(msg(1, { event: "left" }), true)).toBe("Siz gruptan ayrıldınız");
  });

  it("names the day", () => {
    const now = new Date(2026, 11, 22, 9);
    expect(dayLabel(new Date(2026, 11, 22, 8).toISOString(), now)).toBe("Bugün");
    expect(dayLabel(new Date(2026, 11, 21, 23).toISOString(), now)).toBe("Dün");
    expect(dayLabel(new Date(2025, 0, 5).toISOString(), now)).toBe("5 Ocak 2025");
  });
});
