import type { Content } from "pdfmake/interfaces";
import { framed, pdfBlob } from "./document-pdf";
import { type Frame, type FrameInfo, RECORD_LOCALE } from "./pdf-frame";

// The handover record is a legal document kept with the person, so it is always Turkish.

export interface HandoverItem {
  assignment_id?: string | null;
  tag: string;
  name: string;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  note: string | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString(RECORD_LOCALE);
const moment = (iso: string) =>
  new Date(iso).toLocaleString(RECORD_LOCALE, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  });

/**
 * The record on the firm's own page design. "sign" is the paper to be signed: it has its two signature lines
 * whatever the design says. "record" keeps what the person confirmed in Motivera and is not signed again.
 */
export function handoverPage(
  frame: Frame,
  person: string,
  items: HandoverItem[],
  use: "sign" | "record",
): [Frame, FrameInfo, Content[]] {
  const head = ["Zimmet no", "Eşya", "Seri no", "Teslim tarihi"]; // i18n-stored
  const body: Content[] = [
    {
      text: [{ text: "Teslim alan: " /* i18n-stored */, bold: true }, person],
      margin: [0, 0, 0, 10],
    },
    {
      table: {
        headerRows: 1,
        widths: ["auto", "*", "auto", "auto"],
        body: [
          head.map((text) => ({ text, bold: true })),
          ...items.map((i) => [
            i.tag,
            i.note ? `${i.name}\n${i.note}` : i.name,
            i.serial_no ?? "—",
            day(i.assigned_at),
          ]),
        ],
      },
      layout: "lightHorizontalLines",
    },
    {
      text: "Yukarıda belirtilen eşyayı sağlam ve eksiksiz teslim aldım." /* i18n-stored */,
      margin: [0, 16, 0, 0],
    },
    ...items.flatMap((i) =>
      i.confirmed_at
        ? [
            {
              text: `${i.tag}: ${person}, bu eşyayı teslim aldığını ${moment(i.confirmed_at)} tarihinde Motivera'da kendi hesabıyla onayladı.` /* i18n-stored */,
              margin: [0, 8, 0, 0] as [number, number, number, number],
              fontSize: 9,
            },
          ]
        : [],
    ),
  ];
  const sign = use === "sign";
  return [
    { ...frame, style: { ...frame.style, signatures: sign } },
    {
      title: "Zimmet teslim tutanağı" /* i18n-stored */,
      date: day(new Date().toISOString()),
      letterhead: true,
      ...(sign && { signers: ["Teslim alan", "Teslim eden"] }), // i18n-stored
    },
    body,
  ];
}

export async function handoverPdf(
  tenantId: string,
  firm: string,
  person: string,
  items: HandoverItem[],
  use: "sign" | "record",
): Promise<Blob> {
  // Loaded here: it reaches the database, which the page builder above does not need.
  const { loadFrame } = await import("./pdf-firm");
  const { importantLabel } = await import("./important");
  const label = await importantLabel(
    tenantId,
    "assets",
    items.flatMap((i) => i.assignment_id ?? []),
  );
  const frame = { ...(await loadFrame(tenantId, firm)), label };
  return pdfBlob(framed(...handoverPage(frame, person, items, use)));
}
