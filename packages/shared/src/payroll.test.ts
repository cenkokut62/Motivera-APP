import { describe, expect, it } from "vitest";
import { isValidIban, isValidNationalId, normalizeIban } from "./payroll";

// Valid values built from the check rules, not real people.
function nationalId(first9: number[]) {
  const odd = first9[0]! + first9[2]! + first9[4]! + first9[6]! + first9[8]!;
  const even = first9[1]! + first9[3]! + first9[5]! + first9[7]!;
  const d10 = (((odd * 7 - even) % 10) + 10) % 10;
  const d11 = [...first9, d10].reduce((a, b) => a + b, 0) % 10;
  return [...first9, d10, d11].join("");
}
function iban(bban: string) {
  let rest = 0;
  for (const c of `${bban}292700`) rest = (rest * 10 + Number(c)) % 97;
  return `TR${String(98 - rest).padStart(2, "0")}${bban}`;
}

describe("national id", () => {
  const ok = nationalId([3, 8, 1, 4, 5, 0, 2, 7, 6]);
  it("accepts a number with correct check digits", () => expect(isValidNationalId(ok)).toBe(true));
  it("rejects a wrong check digit, a leading zero, wrong length", () => {
    expect(isValidNationalId(ok.slice(0, 10) + ((Number(ok[10]) + 1) % 10))).toBe(false);
    expect(isValidNationalId(`0${ok.slice(1)}`)).toBe(false);
    expect(isValidNationalId(ok.slice(0, 10))).toBe(false);
  });
});

describe("iban", () => {
  const ok = iban("000620" + "1234567890123456");
  it("accepts a valid TR IBAN with spaces and lower case", () => {
    expect(isValidIban(ok)).toBe(true);
    expect(isValidIban(ok.toLowerCase().replace(/(.{4})/g, "$1 "))).toBe(true);
    expect(normalizeIban(" tr12 3 ")).toBe("TR123");
  });
  it("rejects a changed digit and other countries", () => {
    expect(isValidIban(ok.slice(0, -1) + ((Number(ok.at(-1)) + 1) % 10))).toBe(false);
    expect(isValidIban(`DE${ok.slice(2)}`)).toBe(false);
  });
});
