import { downloadCsv } from "@motivera/ui/csv";
import { dateLocale, t } from "@motivera/ui/i18n";
import { pdfBlob } from "./document-pdf";
import { framePdf } from "./pdf-frame";
import { loadFrame } from "./pdf-firm";
import { day, enps, signed, type Survey } from "./survey-model";

const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 120);
const header = () => [t("Soru"), t("Yanıt"), t("Sayı")];

/** Totals only: no export ever carries more than the screen shows. */
function rows(survey: Survey): string[][] {
  const out: string[][] = [];
  for (const q of survey.questions) {
    const r = survey.summary.questions?.[q.id];
    if (q.kind === "text") {
      for (const c of r?.comments ?? []) out.push([q.text, c, ""]);
      continue;
    }
    for (const [key, n] of Object.entries(r?.counts ?? {})) out.push([q.text, key, String(n)]);
  }
  for (const d of survey.summary.departments ?? [])
    out.push([t("Bölüm puanı"), d.name, d.score === null ? "" : signed(d.score)]);
  return out;
}

export function surveyCsv(survey: Survey) {
  downloadCsv(`${fileName(survey.title)}.csv`, header(), rows(survey));
}

export async function surveyPdf(firm: { tenantId: string; tenantName: string }, survey: Survey) {
  const frame = await loadFrame(firm.tenantId, firm.tenantName);
  const date = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(new Date());
  const score = enps(survey.summary);
  const summary = [
    day(survey.closed_on!),
    t("{count} yanıt", { count: survey.summary.responses ?? 0 }),
    ...(score === null ? [] : [`eNPS ${signed(score)}`]),
  ].join(", ");
  const blob = await pdfBlob({
    ...framePdf(frame, { title: survey.title, date, letterhead: true }, [
      { text: survey.title, bold: true, fontSize: 13, margin: [0, 0, 0, 4] },
      { text: summary, margin: [0, 0, 0, 12] },
      {
        table: {
          headerRows: 1,
          widths: ["*", "*", "auto"],
          body: [header().map((text) => ({ text, bold: true })), ...rows(survey)],
        },
        layout: "lightHorizontalLines",
        fontSize: 9,
      },
    ]),
    defaultStyle: { font: "Plex" /* i18n-stored */, fontSize: 10 },
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName(survey.title)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
