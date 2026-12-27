import { describe, expect, it } from "vitest";
import { parsePrefs, shouldRing } from "./chat-sound";

describe("chat sound", () => {
  it("rings only for somebody else's message that is not muted or on screen", () => {
    const quiet = { mine: false, muted: false, watching: false };
    expect(shouldRing(quiet)).toBe(true);
    expect(shouldRing({ ...quiet, mine: true })).toBe(false);
    expect(shouldRing({ ...quiet, muted: true })).toBe(false);
    expect(shouldRing({ ...quiet, watching: true })).toBe(false);
  });
  it("falls back when the stored value is missing or broken", () => {
    const usual = { on: true, sound: "cin", volume: 70 };
    expect(parsePrefs(null)).toEqual(usual);
    expect(parsePrefs("{")).toEqual(usual);
    expect(parsePrefs('{"sound":"yok","volume":400,"on":false}')).toEqual({
      on: false,
      sound: "cin",
      volume: 100,
    });
  });
});
