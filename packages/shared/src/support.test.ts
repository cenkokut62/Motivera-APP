import { expect, it } from "vitest";
import { supportAutoText } from "./support";

it("fills every field of an automatic message with its sample", () => {
  expect(supportAutoText("{{ad}} {{numara}} {{konu}} {{firma}} {{ad}}")).not.toContain("{{");
  expect(supportAutoText("{{yok}} kalır")).toBe("{{yok}} kalır");
});
