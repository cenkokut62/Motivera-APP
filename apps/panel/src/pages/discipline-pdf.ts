import type { Content } from "pdfmake/interfaces";
import { framed, pdfBlob } from "./document-pdf";
import { type Frame, FRAME_WIDTH, RECORD_LOCALE } from "./pdf-frame";

// The papers of a disciplinary case are records kept with the person, so they are always Turkish.

export interface CasePaper {
  person: string;
  /** Printed on every paper, and written by hand on a plain sheet. */
  no: string;
  incidentOn: string;
}

const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(RECORD_LOCALE, {
    dateStyle: "long",
  });
const today = () => new Date().toLocaleDateString("sv-SE");

const who = (p: CasePaper): Content => ({
  table: {
    widths: ["auto", "*"],
    body: [
      ["Dosya no", p.no], // i18n-stored
      ["Personel", p.person], // i18n-stored
      ["Olay tarihi", day(p.incidentOn)], // i18n-stored
    ],
  },
  layout: "noBorders",
  margin: [0, 0, 0, 14],
});

const title = (text: string): Content => ({
  text,
  bold: true,
  fontSize: 14,
  margin: [0, 0, 0, 10],
});

const lines = (count: number): Content => ({
  stack: Array.from({ length: count }, () => ({
    canvas: [
      {
        type: "line" as const,
        x1: 0,
        y1: 0,
        x2: FRAME_WIDTH,
        y2: 0,
        lineWidth: 0.5,
        lineColor: "#b9b9c2",
      },
    ],
    margin: [0, 24, 0, 0] as [number, number, number, number],
  })),
});

const signatures = (...names: string[]): Content => ({
  unbreakable: true,
  margin: [0, 34, 0, 0],
  columnGap: 36,
  columns: names.map((name) => ({
    stack: [
      { text: name, bold: true },
      { text: "Ad Soyad, imza, tarih" /* i18n-stored */, fontSize: 8, margin: [0, 2, 0, 28] },
    ],
  })),
});

function page(frame: Frame, heading: string, body: Content[]) {
  return framed(
    // Each paper has its own signature lines, whatever the firm's design says.
    { ...frame, style: { ...frame.style, signatures: false } },
    { title: heading, date: day(today()), letterhead: true },
    body,
  );
}

/** What the person receives: the incident record, the request and the form to answer on. */
export function noticeDefinition(
  frame: Frame,
  p: CasePaper,
  incident: string,
  due: string,
): ReturnType<typeof framed> {
  // The form is filled in on its own, so it carries the letterhead too.
  const letterhead = (page(frame, "", []).content as Content[]).slice(0, 3);
  return page(frame, "Tutanak ve savunma istemi" /* i18n-stored */, [
    who(p),
    title("Olay tutanağı"), // i18n-stored
    { text: incident },
    signatures("Tutanağı düzenleyen", "Tanık"), // i18n-stored
    title("Savunma istemi"), // i18n-stored
    {
      text: `Sayın ${p.person}, yukarıdaki tutanakta anlatılan olayla ilgili yazılı savunmanızı en geç ${day(due)} günü sonuna kadar vermenizi rica ederiz. Savunmanızı kendi el yazınızla yazıp imzalayın. Süresinde savunma vermezseniz, savunma hakkınızdan vazgeçmiş sayılabilirsiniz.` /* i18n-stored */,
    },
    signatures("İşveren vekili", "Tebellüğ eden"), // i18n-stored
    { stack: letterhead, pageBreak: "before" },
    title("Savunma formu"), // i18n-stored
    {
      columnGap: 16,
      columns: [
        {
          width: "*",
          stack: [
            who(p),
            { text: [{ text: "Son gün: " /* i18n-stored */, bold: true }, day(due)] },
          ],
        },
        // Only the case number: the code carries no personal data.
        { width: "auto", qr: p.no, fit: 64 },
      ],
      margin: [0, 0, 0, 10],
    },
    {
      text: "Savunmanızı bu sayfaya el yazınızla yazın. Yazıcınız yoksa boş bir A4 kâğıda yazıp üstüne dosya numarasını ekleyebilirsiniz. İmzaladıktan sonra Motivera uygulamasından fotoğrafını yükleyin ve aslını insan kaynaklarına teslim edin." /* i18n-stored */,
      fontSize: 9,
    },
    // A logo takes room; the form has to stay on one page with its signature.
    lines(frame.logo ? 10 : 15),
    signatures(p.person),
  ]);
}

export function decisionDefinition(
  frame: Frame,
  p: CasePaper,
  penalty: string,
  decision: string,
  decidedOn: string,
): ReturnType<typeof framed> {
  return page(frame, "Disiplin kararı" /* i18n-stored */, [
    who(p),
    { text: [{ text: "Karar tarihi: " /* i18n-stored */, bold: true }, day(decidedOn)] },
    {
      text: [{ text: "Sonuç: " /* i18n-stored */, bold: true }, penalty],
      margin: [0, 4, 0, 14],
    },
    title("Karar ve gerekçesi"), // i18n-stored
    { text: decision },
    signatures("İşveren vekili"), // i18n-stored
  ]);
}

/** The paper signed when the decision is handed over in person. */
export function serviceDefinition(frame: Frame, p: CasePaper): ReturnType<typeof framed> {
  return page(frame, "Tebliğ tutanağı" /* i18n-stored */, [
    who(p),
    {
      text: `Yukarıdaki dosyada verilen karar ${p.person} adlı personele tebliğ edilmiştir.` /* i18n-stored */,
    },
    { text: "Tebliğ yolu: elden, imza karşılığı" /* i18n-stored */, margin: [0, 10, 0, 0] },
    {
      text: "Tebliğ tarihi: ............................" /* i18n-stored */,
      margin: [0, 10, 0, 0],
    },
    signatures("Tebliğ eden", "Tebellüğ eden"), // i18n-stored
  ]);
}

export { pdfBlob };
