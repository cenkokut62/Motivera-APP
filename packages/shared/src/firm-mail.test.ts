import { describe, expect, it } from "vitest";
import { renderEmail } from "./email-templates";
import { firmHtmlProblems, firmMailError, firmMailHtml, firmMailText } from "./firm-mail";
import { FIRM_MAIL_DESIGNS } from "./firm-mail-designs";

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
  it("accepts every ready design", () => {
    for (const d of FIRM_MAIL_DESIGNS)
      expect([d.key, firmHtmlProblems(d.html)]).toEqual([d.key, []]);
  });
  it("refuses what a mail may not carry", () => {
    const ok = "<p>{{metin}}</p>";
    expect(firmHtmlProblems(ok)).toEqual([]);
    for (const good of [
      '<a href="https://motivera.app">x</a>',
      "<a href='{{panel}}'>x</a>",
      '<a href = "#x">x</a>',
      '<meta content="text/html" http-equiv="content-type">',
    ])
      expect([good, firmHtmlProblems(ok + good)]).toEqual([good, []]);
    for (const bad of [
      "{{soyad}}",
      "<script>x</script>",
      "< form>",
      '<img src="https://x.test/a.png" onerror="x">',
      "<img/onerror=x>",
      '<a href="javascript:x">',
      "<a href=http://x.test>",
      '<a href="{{firma}}">',
      '<img src="data:image/png;base64,x">',
      '<meta http-equiv="refresh">',
      "a".repeat(50_000),
    ])
      expect([bad.slice(0, 60), firmHtmlProblems(ok + bad).length]).toEqual([bad.slice(0, 60), 1]);
    expect(firmHtmlProblems("<p>x</p>")[0]).toContain("{{metin}}");
  });
  it("fills a design with escaped values, once", () => {
    const mail = {
      subject: "K",
      body: "a\nb",
      name: '"><i>',
      firm: "{{ad}}",
      panelUrl: "https://p.test/",
    };
    expect(firmMailHtml('<p title="{{ad}}">{{metin}} {{firma}}</p>', mail)).toBe(
      '<p title="&#34;&#62;&#60;i&#62;">a<br>b {{ad}}</p>',
    );
  });
});
