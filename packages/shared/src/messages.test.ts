import { expect, test } from "vitest";
import { fileSize } from "./messages";

test("fileSize picks the unit", () => {
  expect(fileSize(0)).toBe("0 KB");
  expect(fileSize(1)).toBe("1 KB");
  expect(fileSize(1.5 * 1024 ** 2)).toBe("1,5 MB");
  expect(fileSize(5 * 1024 ** 3)).toBe("5 GB");
});
