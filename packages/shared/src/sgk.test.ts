import { describe, expect, it } from "vitest";
import { SGK_LEAVE_REASONS } from "./sgk";

describe("SGK_LEAVE_REASONS", () => {
  it("matches the Ek-5 form: 1-5 and 8-41, stored as two digits", () => {
    const codes = SGK_LEAVE_REASONS.map(([c]) => c);
    expect(codes).toHaveLength(39);
    expect(codes.every((c) => /^[0-9]{2}$/.test(c))).toBe(true);
    expect(codes).not.toContain("06");
    expect(codes).not.toContain("07");
    expect([...codes].sort()).toEqual(codes);
  });
});
