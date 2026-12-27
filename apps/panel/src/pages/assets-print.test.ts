import { expect, it } from "vitest";
import { handoverPage } from "./assets-pdf";
import { DEFAULT_STYLE } from "./pdf-frame";
import { labelCss, labelSizeProblem } from "./assets-print";

it("checks the label size and keeps the QR inside the label", () => {
  expect(labelSizeProblem("a4")).toBeNull();
  expect(labelSizeProblem({ width: 50, height: 30 })).toBeNull();
  expect(labelSizeProblem({ width: 10, height: 30 })).toBe("En 25 ile 150 mm arasında olmalı");
  expect(labelSizeProblem({ width: 50, height: NaN })).toBe("Boy 15 ile 100 mm arasında olmalı");
  expect(labelCss({ width: 50, height: 30 })).toContain("@page{size:50mm 30mm;margin:0}");
  expect(labelCss({ width: 50, height: 30 })).toContain(".l svg{width:22.5mm;height:22.5mm");
  expect(labelCss({ width: 100, height: 15 })).toContain(".l svg{width:11mm;height:11mm");
});

it("puts signature lines on the paper record whatever the firm design says", () => {
  const frame = { style: DEFAULT_STYLE, details: [], firm: "Örnek A.Ş." };
  const item = {
    tag: "Z-1",
    name: "Dizüstü",
    serial_no: null,
    assigned_at: "2027-01-02",
    confirmed_at: null,
    note: null,
  };
  const [paper, info] = handoverPage(frame, "Ayşe Kaya", [item], "sign");
  expect(paper.style.signatures).toBe(true);
  expect(info.signers).toHaveLength(2);
  const [kept, , body] = handoverPage(
    frame,
    "Ayşe Kaya",
    [{ ...item, confirmed_at: "2027-01-03T09:00:00Z" }],
    "record",
  );
  expect(kept.style.signatures).toBe(false);
  expect(JSON.stringify(body)).toContain("kendi hesabıyla onayladı");
});
