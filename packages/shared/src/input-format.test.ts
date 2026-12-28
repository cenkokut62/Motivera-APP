import { describe, expect, it } from "vitest";
import {
  formatIban,
  maskedIban,
  moneyText,
  moneyValue,
  parseMoney,
  typeIban,
  typeMoney,
} from "./input-format";

describe("money", () => {
  it("groups thousands while typing and keeps the comma", () => {
    expect(typeMoney("1250")).toBe("1.250");
    expect(typeMoney("1.2500")).toBe("12.500");
    expect(typeMoney("12,")).toBe("12,");
    expect(typeMoney("12,0")).toBe("12,0");
    expect(typeMoney("12,059")).toBe("12,05");
    expect(typeMoney(",5")).toBe("0,5");
    expect(typeMoney("007")).toBe("7");
    expect(typeMoney("abc")).toBe("");
  });
  it("turns the text into the canonical value and back", () => {
    expect(moneyValue("1.250,5")).toBe("1250.5");
    expect(moneyValue("12,")).toBe("12");
    expect(moneyValue("")).toBe("");
    expect(moneyText("1250.5")).toBe("1.250,50");
    expect(moneyText(null)).toBe("");
    expect(parseMoney("45.000")).toBe(45000);
    expect(parseMoney("45000.50")).toBe(45000.5);
  });
});

describe("iban", () => {
  it("groups in fours", () => {
    expect(formatIban("tr330006100519786457841326")).toBe("TR33 0006 1005 1978 6457 8413 26");
    expect(maskedIban("TR** **** **** **** **** 1326")).toBe("TR** **** **** **** **** **13 26");
  });
  it("keeps TR and 24 digits", () => {
    expect(typeIban("TR33 0006 1005 1978 6457 8413 26 99")).toBe("TR330006100519786457841326");
    expect(typeIban("33")).toBe("TR33");
    expect(typeIban("TR")).toBe("");
  });
});
