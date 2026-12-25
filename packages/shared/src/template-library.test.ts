import { expect, it } from "vitest";
import { offeredTemplate } from "./features";

it("offers a template by sector", () => {
  expect(offeredTemplate({ hidden: false, sectors: null }, undefined)).toBe(true);
  expect(offeredTemplate({ hidden: true, sectors: null }, "food")).toBe(false);
  expect(offeredTemplate({ hidden: false, sectors: ["food"] }, "food")).toBe(true);
  expect(offeredTemplate({ hidden: false, sectors: ["food"] }, null)).toBe(false);
});
