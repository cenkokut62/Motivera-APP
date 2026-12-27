import { describe, expect, it } from "vitest";
import { mentionAt, mentionIds, mentionMatches, mentionParts } from "./chat-mention";

const people = [
  { id: "1", name: "Ece Yıldız" },
  { id: "2", name: "İrem Kaya" },
  { id: "3", name: "Ali Demir" },
  { id: "4", name: "Ali Demir" },
];

describe("chat mentions", () => {
  it("finds the @ being typed anywhere in the text", () => {
    expect(mentionAt("Merhaba @ec sonra", 11)).toEqual({ start: 8, query: "ec" });
    expect(mentionAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionAt("ece@firma.com", 13)).toBeNull();
  });
  it("matches any word of the name with Turkish capitals", () => {
    expect(mentionMatches(people, "yıl").map((p) => p.id)).toEqual(["1"]);
    expect(mentionMatches(people, "ir").map((p) => p.id)).toEqual(["2"]);
  });
  it("lets the picked person decide between two of the same name", () => {
    expect(mentionIds("@Ali Demir bak", people, new Set(["4"]))).toEqual(["4"]);
    expect(mentionIds("@Ali Demir bak", people, new Set())).toEqual(["3", "4"]);
    expect(mentionIds("@herkes bak", people, new Set(), "herkes")).toHaveLength(4);
    expect(mentionIds("bak", people, new Set(["1"]))).toEqual([]);
  });
  it("does not take the start of a longer word for a name", () => {
    expect(mentionIds("@Ali Demirci bak", people, new Set())).toEqual([]);
    expect(mentionIds("@Toussaint", people, new Set(), "tous")).toEqual([]);
    expect(mentionIds("@Ece Yıldız'a sor", people, new Set())).toEqual(["1"]);
    expect(mentionParts("@Ali Demirci", ["Ali Demir"])).toEqual([
      { text: "@Ali Demirci", mention: false },
    ]);
  });
  it("marks mentioned names in a sent text", () => {
    expect(mentionParts("Selam @Ece Yıldız!", ["Ece Yıldız"])).toEqual([
      { text: "Selam ", mention: false },
      { text: "@Ece Yıldız", mention: true },
      { text: "!", mention: false },
    ]);
  });
});
