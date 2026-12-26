import { describe, expect, it } from "vitest";
import { type History, historyStep } from "./history";

const set = (h: History<number>, next: number, merge = false) =>
  historyStep(h, { type: "set", next, merge });

describe("historyStep", () => {
  const start: History<number> = { past: [], now: 1, future: [] };
  it("goes back and forward, and a new change drops the redo", () => {
    const h = set(set(start, 2), 3);
    const back = historyStep(h, { type: "undo" });
    expect(back.now).toBe(2);
    expect(historyStep(back, { type: "redo" }).now).toBe(3);
    expect(set(back, 9).future).toEqual([]);
  });
  it("folds quick changes into one step", () => {
    const h = set(set(start, 2), 3, true);
    expect(historyStep(h, { type: "undo" }).now).toBe(1);
  });
});
