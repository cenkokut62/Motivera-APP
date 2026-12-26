import { dateLocale, t } from "@motivera/ui/i18n";
import { downloadCsv } from "@motivera/ui/csv";
import { pdfBlob } from "./document-pdf";
import { framePdf } from "./pdf-frame";
import { loadFrame } from "./pdf-firm";
import type { ReportRow } from "./announcements";

const when = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "short", timeStyle: "short" });

export function readerState(r: ReportRow) {
  if (r.acked_at) return t("Onayladı, {date}", { date: when.format(new Date(r.acked_at)) });
  if (r.read_at) return t("Okudu, {date}", { date: when.format(new Date(r.read_at)) });
  return r.late ? t("Yayından sonra katıldı") : t("Henüz okumadı");
}

const header = () => [t("Ad Soyad"), t("Bölüm"), t("Durum")];
const cells = (r: ReportRow) => [r.full_name, r.department ?? "", readerState(r)];

export function reportCsv(title: string, rows: ReportRow[]) {
  downloadCsv(`${fileName(title)}.csv`, header(), rows.map(cells));
}

export async function reportPdf(
  firm: { tenantId: string; tenantName: string },
  title: string,
  summary: string,
  rows: ReportRow[],
) {
  const frame = await loadFrame(firm.tenantId, firm.tenantName);
  const date = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(new Date());
  const blob = await pdfBlob({
    ...framePdf(frame, { title, date, letterhead: true }, [
      { text: title, bold: true, fontSize: 13, margin: [0, 0, 0, 4] },
      { text: summary, margin: [0, 0, 0, 12] },
      {
        table: {
          headerRows: 1,
          widths: ["*", "auto", "auto"],
          body: [header().map((text) => ({ text, bold: true })), ...rows.map(cells)],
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
  a.download = `${fileName(title)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 120);
