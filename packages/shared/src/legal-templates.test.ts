import { describe, expect, it } from "vitest";
import { legalDefaults, legalTemplate } from "./legal-templates";

describe("legalTemplate", () => {
  it("writes the trade name and only the details the profile holds", () => {
    const text = legalTemplate("privacy_notice", "Kaya", {
      legal_name: "Kaya Tekstil A.Ş.",
      mersis_no: "0123456789012345",
      tax_no: "1234567890",
    });
    expect(text).toContain(
      "KAYA TEKSTİL A.Ş.\nMERSİS no: 0123456789012345\nAdres: [Şirket adresi]",
    );
    expect(text).not.toContain("Vergi dairesi ve no");
    expect(text).not.toContain("{{");
  });
  it("falls back to the panel name", () => {
    expect(legalTemplate("special_consent", "Kaya")).toContain("KAYA ÖZEL NİTELİKLİ");
  });
});

describe("legalDefaults", () => {
  it("suggests nothing it does not know", () => {
    expect(legalDefaults({ province: "Muğla" })).toEqual({});
    expect(
      legalDefaults({ address: "Atatürk Cad. 12", district: "Fethiye", province: "Muğla" }),
    ).toMatchObject({ "Şirket adresi": "Atatürk Cad. 12, Fethiye/Muğla" });
  });
});
