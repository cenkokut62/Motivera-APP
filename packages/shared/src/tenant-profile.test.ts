import { describe, expect, it } from "vitest";
import {
  PROVINCES,
  profileDigits,
  TENANT_PROFILE_FIELDS,
  TENANT_PROFILE_LABELS,
  tenantProfileSchema,
} from "./tenant-profile";

const blank = Object.fromEntries(TENANT_PROFILE_FIELDS.map((f) => [f, ""]));
const parse = (o: Record<string, string>) => tenantProfileSchema.safeParse({ ...blank, ...o });

describe("tenantProfileSchema", () => {
  it("stores blanks as null", () => {
    expect(Object.values(parse({}).data!).every((v) => v === null)).toBe(true);
  });
  it("cleans what people paste", () => {
    expect(
      parse({
        website: "kayatekstil.com.tr",
        tax_no: "123 456 78 90",
        nace_code: "620101",
        founded_year: "1998",
        legal_name: " Kaya Tekstil A.Ş. ",
      }).data,
    ).toMatchObject({
      website: "https://kayatekstil.com.tr",
      tax_no: "1234567890",
      nace_code: "62.01.01",
      founded_year: 1998,
      legal_name: "Kaya Tekstil A.Ş.",
    });
  });
  it.each([
    ["tax_no", "10000000146"],
    ["mersis_no", "123"],
    ["postal_code", "4830"],
    ["email", "info"],
    ["website", "javascript:alert(1)"],
    ["founded_year", "98"],
    ["nace_code", "62"],
    ["sector", "x"],
  ])("refuses %s %s", (field, value) => {
    expect(parse({ [field]: value }).error?.issues[0]?.path).toEqual([field]);
  });
});

it("lists every field once and all 81 provinces", () => {
  expect([...TENANT_PROFILE_FIELDS].sort()).toEqual(Object.keys(TENANT_PROFILE_LABELS).sort());
  expect(new Set(PROVINCES).size).toBe(81);
});

describe("profileDigits", () => {
  it("drops separators and refuses what is too long instead of cutting it", () => {
    expect(profileDigits("tax_no", "123 456 78-90")).toBe("1234567890");
    expect(profileDigits("tax_no", "10000000146")).toBeNull();
    expect(profileDigits("mersis_no", "0123456789012345")).toBe("0123456789012345");
  });
});

describe("tax number", () => {
  it("refuses ten digits with a wrong check digit", () => {
    const ok = (tax_no: string) => tenantProfileSchema.shape.tax_no.safeParse(tax_no).success;
    expect(ok("1234567890")).toBe(true);
    expect(ok("1234567891")).toBe(false);
  });
});
