import { describe, expect, it } from "vitest";
import { normalizeTrMobile, signupSchema, suggestTenantSlug } from "./signup";
import { tenantSlugSchema } from "./tenant-slug";

describe("normalizeTrMobile", () => {
  it.each(["0532 123 45 67", "+90 (532) 123-45-67", "5321234567", "905321234567"])(
    "normalizes %s",
    (v) => {
      expect(normalizeTrMobile(v)).toBe("+905321234567");
    },
  );
  it.each(["0212 123 45 67", "+44 7700 900123", "532123456"])("rejects %s", (v) => {
    expect(normalizeTrMobile(v)).toBeNull();
  });
});

describe("suggestTenantSlug", () => {
  it.each([
    ["Demir Lojistik A.Ş.", "demir-lojistik"],
    ["Çağlar Gıda San. ve Tic. Ltd. Şti.", "caglar-gida"],
    ["İstanbul Özel Sağlık", "istanbul-ozel-saglik"],
    ["HQ", "hq-ik"],
  ])("%s -> %s", (name, slug) => {
    expect(suggestTenantSlug(name)).toBe(slug);
    expect(tenantSlugSchema.safeParse(slug).success).toBe(true);
  });
});

describe("signupSchema", () => {
  const valid = {
    fullName: "Ayşe Demir",
    email: " Ayse.Demir@DemirLojistik.com.tr ",
    phone: "0532 123 45 67",
    password: "Guvenli2026Sifre",
    companyName: "Demir Lojistik A.Ş.",
    slug: "demir-lojistik",
    employeeRange: "51-200",
    sector: "logistics",
    title: "hr",
    acceptTerms: true,
    marketingConsent: false,
    turnstileToken: "token",
  };

  it("accepts and normalizes a valid signup", () => {
    const r = signupSchema.parse(valid);
    expect(r.email).toBe("ayse.demir@demirlojistik.com.tr");
    expect(r.phone).toBe("+905321234567");
  });
  it("requires terms acceptance", () => {
    expect(signupSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
  });
  it.each(["kisa1A", "tamamikucuk2026", "TAMAMIBUYUK2026", "HarfVarRakamYok"])(
    "rejects weak password %s",
    (p) => {
      expect(signupSchema.safeParse({ ...valid, password: p }).success).toBe(false);
    },
  );
  it("rejects a non-+90 phone", () => {
    expect(signupSchema.safeParse({ ...valid, phone: "+44 7700 900123" }).success).toBe(false);
  });
});
