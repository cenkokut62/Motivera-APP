import { expect, it } from "vitest";
import { noticeDefinition } from "./discipline-pdf";
import { DEFAULT_STYLE } from "./pdf-frame";

it("prints the record, the request and the form with the case number", () => {
  const paper = JSON.stringify(
    noticeDefinition(
      { style: { ...DEFAULT_STYLE, signatures: false }, details: [], firm: "Kaya Tekstil" },
      { person: "Serkan Koç", no: "D-0007", incidentOn: "2026-12-18" },
      "Koruyucu gözlük takılmadı.",
      "2026-12-30",
    ).content,
  );
  expect(paper).toContain("D-0007");
  expect(paper).toContain("Koruyucu gözlük takılmadı.");
  expect(paper).toContain("30 Aralık 2026");
  expect(paper).toContain("Savunma formu");
  // The person signs under their own name on the form.
  expect(paper.match(/Serkan Koç/g)!.length).toBeGreaterThan(2);
});
