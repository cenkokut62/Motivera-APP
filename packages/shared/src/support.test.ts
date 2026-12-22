import { expect, it } from "vitest";
import { slashQuery, supportText } from "./support";

it("fills a support text with samples or with the ticket", () => {
  expect(supportText("{{ad}} {{numara}} {{konu}} {{firma}} {{ad}}")).not.toContain("{{");
  expect(supportText("{{yok}} kalır")).toBe("{{yok}} kalır");
  const t = { opener_name: "Ayşe Nur Kaya", number: 7, subject: "{{ad}} $&", tenant_name: "Ege" };
  expect(supportText("{{ad}}, #{{numara}} {{konu}} {{firma}}", t)).toBe(
    "Ayşe Nur, #7 {{ad}} $& Ege",
  );
  expect(supportText("{{ad}}", { ...t, opener_name: null })).toBe("değerli kullanıcımız");
});

it("finds the slash being typed", () => {
  expect(slashQuery("/")).toEqual({ at: 0, query: "" });
  expect(slashQuery("Merhaba /ek bil")).toEqual({ at: 8, query: "ek bil" });
  expect(slashQuery("satır\n/ç")).toEqual({ at: 6, query: "ç" });
  for (const s of ["", "ve/veya", "1 / 2", "https://x", "/a\nb"]) expect(slashQuery(s)).toBeNull();
});
