import { dateLocale, t } from "@motivera/ui/i18n";
import { downloadCsv } from "@motivera/ui/csv";
import { pdfBlob } from "./document-pdf";
import { framePdf } from "./pdf-frame";
import { loadFrame } from "./pdf-firm";
import { dayOf, type ReportRow } from "./report-filter";
import { csvValue, excelCell, type ReportColumn, shown } from "./report-defs";

export type Format = "xlsx" | "pdf" | "csv";

export interface Export {
  title: string;
  file: string;
  /** Period, filters and limit notes, printed under the PDF's title. */
  summary: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export async function download(
  format: Format,
  e: Export,
  firm: { tenantId: string; tenantName: string },
) {
  const name = `${e.file}-${dayOf(new Date().toISOString())}.${format}`;
  const header = e.columns.map((c) => c.label);
  if (format === "csv")
    return downloadCsv(
      name,
      header,
      e.rows.map((r) => e.columns.map((c) => csvValue(c, r))),
    );
  if (format === "xlsx") {
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    await writeXlsxFile([
      {
        sheet: e.title.replace(/[\\/:*?[\]]+/g, " ").slice(0, 31),
        data: [
          header.map((value) => ({ value, fontWeight: "bold" as const })),
          ...e.rows.map((r) => e.columns.map((c) => excelCell(c, r))),
        ],
        columns: e.columns.map((c) => ({ width: c.kind === "person" ? 26 : 16 })),
        stickyRowsCount: 1,
      },
    ]).toFile(name);
    return;
  }
  const frame = await loadFrame(firm.tenantId, firm.tenantName);
  const date = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(new Date());
  const blob = await pdfBlob({
    ...framePdf(frame, { title: e.title, date, letterhead: true, landscape: true }, [
      // The frame prints the title.
      { text: e.summary || t("Bütün satırlar"), margin: [0, 0, 0, 12] },
      {
        table: {
          headerRows: 1,
          widths: e.columns.map((c) => (c.kind === "person" ? "*" : "auto")),
          body: [
            header.map((text) => ({ text, bold: true })),
            ...e.rows.map((r) => e.columns.map((c) => shown(c, r))),
          ],
        },
        layout: "lightHorizontalLines",
        fontSize: e.columns.length > 8 ? 7 : 8.5,
      },
    ]),
    defaultStyle: { font: "Plex" /* i18n-stored */, fontSize: 9 },
  });
  save(blob, name);
}
