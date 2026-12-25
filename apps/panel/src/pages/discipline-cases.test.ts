import { expect, it } from "vitest";
import { nextSteps } from "./discipline";

it("offers only the next step of a case", () => {
  expect(nextSteps("open").map((s) => s.step)).toEqual(["request"]);
  expect(nextSteps("defence_requested").map((s) => s.step)).toEqual(["defence", "no_defence"]);
  expect(nextSteps("served")).toEqual([]);
  expect(nextSteps("cancelled")).toEqual([]);
});
