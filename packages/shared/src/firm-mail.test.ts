import { describe, expect, it } from "vitest";
import { renderEmail } from "./email-templates";
import { firmMailError, firmMailText } from "./firm-mail";

describe("firm mail", () => {
  it("fills the fields with the firm or with samples", () => {
    expect(firmMailText("{{ad}}, {{firma}}")).toBe("Selin, Ege Gıda");
    expect(firmMailText("{{ad}}, {{firma}}", { name: "Ece", firm: "Kaya" })).toBe("Ece, Kaya");
  });
  it("names an unknown field", () => {
    expect(firmMailError("Merhaba {{ad}}", "boş")).toBeUndefined();
    expect(firmMailError("Merhaba {{soyad}}", "boş")).toContain("{{soyad}}");
    expect(firmMailError("Merhaba {{ad", "boş")).toContain("{{");
    expect(firmMailError("  ", "boş")).toBe("boş");
  });
  it("keeps the lines and lets no HTML in", () => {
    const { html, text } = renderEmail("firm_message", {
      subject: "Konu",
      body: "Merhaba\n<b>Selin</b>",
      panelUrl: "https://p.test/kaya/",
    });
    expect(html).toContain("Merhaba<br>&#60;b&#62;Selin");
    expect(text).toContain("Merhaba\n<b>Selin</b>");
  });
});
