import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import BASE from "../i18n/dict";
import SCENE_ROWS from "./dict";

// The page test only sees the first screen; this reads every t() and k() text of the scenes.
const keys = readdirSync(import.meta.dirname)
  .filter((f) => f.endsWith(".jsx"))
  .flatMap((f) => [
    ...readFileSync(join(import.meta.dirname, f), "utf8").matchAll(
      /\b[tk]\(\s*"((?:[^"\\]|\\.)*)"/g,
    ),
  ])
  .map((m) => m[1]!);

describe("scene texts", () => {
  it("are in the dictionary for all four languages", () => {
    const known = new Map(([...SCENE_ROWS, ...BASE] as string[][]).map((r) => [r[0], r]));
    expect([...new Set(keys)].filter((k) => !known.get(k)?.[4])).toEqual([]);
  });
});
