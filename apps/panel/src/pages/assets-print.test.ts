import { expect, it } from "vitest";
import { labelCss, labelSizeProblem, wrapText } from "./assets-print";

it("checks the label size and keeps the QR inside the label", () => {
  expect(labelSizeProblem("a4")).toBeNull();
  expect(labelSizeProblem({ width: 50, height: 30 })).toBeNull();
  expect(labelSizeProblem({ width: 10, height: 30 })).toBe("En 25 ile 150 mm arasında olmalı");
  expect(labelSizeProblem({ width: 50, height: NaN })).toBe("Boy 15 ile 100 mm arasında olmalı");
  expect(labelCss({ width: 50, height: 30 })).toContain("@page{size:50mm 30mm;margin:0}");
  expect(labelCss({ width: 50, height: 30 })).toContain(".l svg{width:22.5mm;height:22.5mm");
  expect(labelCss({ width: 100, height: 15 })).toContain(".l svg{width:11mm;height:11mm");
});

it("wraps text at words and cuts a word that is too long", () => {
  const width = (s: string) => s.length;
  expect(wrapText("Dell Latitude 5540 dizüstü", 13, width)).toEqual([
    "Dell Latitude",
    "5540 dizüstü",
  ]);
  expect(wrapText("no ABCDEFGHIJ", 4, width)).toEqual(["no", "ABCD", "EFGH", "IJ"]);
  expect(wrapText("—", 4, width)).toEqual(["—"]);
});
