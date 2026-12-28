import { expect, test } from "vitest";
import { bankAccountSchema, ibanBank, isValidTaxNo } from "./bank-transfer";

test("tax number check digit", () => {
  expect(isValidTaxNo("1234567890")).toBe(true);
  expect(isValidTaxNo("1234567891")).toBe(false);
  expect(isValidTaxNo("123456789")).toBe(false);
});

test("the bank inside an IBAN", () => {
  expect(ibanBank("TR33 0006 1005 1978 6457 8413 26")?.name).toBeUndefined();
  expect(ibanBank("TR000006400000000000000000")?.name).toBe("Türkiye İş Bankası");
});

test("an account keeps a clean IBAN and its own bank", () => {
  const account = {
    id: null,
    iban: "tr33 0006 1005 1978 6457 8413 26",
    bankName: "Test Bankası",
    branch: "",
    holder: "Motivera",
    active: true,
  };
  expect(bankAccountSchema.parse(account).iban).toBe("TR330006100519786457841326");
  expect(bankAccountSchema.safeParse({ ...account, iban: "TR34" }).success).toBe(false);
});
