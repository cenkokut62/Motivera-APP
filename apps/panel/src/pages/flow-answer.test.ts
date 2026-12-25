import { describe, expect, it } from "vitest";
import { parseAnswerNumber } from "./flow-answer";

describe("parseAnswerNumber", () => {
  it("reads a decimal and refuses a thousands separator", () => {
    expect(parseAnswerNumber("1500,5")).toBe(1500.5);
    expect(parseAnswerNumber("12.25")).toBe(12.25);
    expect(parseAnswerNumber("1.500")).toBeNull();
    expect(parseAnswerNumber("1.500,00")).toBeNull();
  });
});
