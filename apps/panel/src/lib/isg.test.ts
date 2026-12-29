import { expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
const { addYears, EXAM_YEARS, TRAINING_MONTHS } = await import("./isg");

it("keeps the statutory intervals and clamps a leap day", () => {
  expect(EXAM_YEARS).toEqual({ low: 5, medium: 3, high: 1 });
  expect(TRAINING_MONTHS).toEqual({ low: 36, medium: 24, high: 12 });
  expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
  expect(addYears("2025-11-30", 3)).toBe("2028-11-30");
});
