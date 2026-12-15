import { describe, expect, it } from "vitest";
import { inForce } from "./discipline";

describe("discipline record in force", () => {
  it("holds without an end date or until its end date", () => {
    expect(inForce({ ends_on: null }, "2026-12-15")).toBe(true);
    expect(inForce({ ends_on: "2026-12-15" }, "2026-12-15")).toBe(true);
    expect(inForce({ ends_on: "2026-12-14" }, "2026-12-15")).toBe(false);
  });
});
