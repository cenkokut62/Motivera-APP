/**
 * The digital personnel ID card: an upright badge with two faces, previewed and printed in the firm's colour.
 * Its QR adds the person to a phone's contacts: work details and their mobile number.
 */
import { t } from "@motivera/ui/i18n";
import { Alert, Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { CircleUserRound, Download } from "@motivera/ui/icons";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import QRCode from "qrcode";
import { type ReactNode, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { pdfBlob, pictureDataUrl } from "./document-pdf";
import { loadFrame } from "./pdf-firm";
import { type IdFirm, type IdPerson, vcard } from "./id-vcard";

const qrSvg = (text: string) =>
  QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "M" });

/** ID-1 (54 × 86 mm) upright, in points. */
const WIDTH = 153;
const HEIGHT = 243.8;
const BAND = 88;
const INK = "#1c1c1f";
const MUTED = "#66666e";
const LINE = "#e2e2e6";
const day = (iso: string) => (iso ? iso.split("-").reverse().join(".") : "");
const initials = (p: IdPerson) => `${p.firstName[0] ?? ""}${p.lastName[0] ?? ""}`;
const legal = (firm: string) =>
  `Bu kart ${firm} tarafından verilmiştir. Bulan kişinin firmaya ulaştırması rica olunur.`; // i18n-stored

/** What the back lists under the QR code; empty ones are left out. */
const contacts = (p: IdPerson, firm: IdFirm) =>
  (
    [
      ["Cep", p.mobile], // i18n-stored
      ["E-posta", p.email], // i18n-stored
      ["Santral", [firm.phone, p.extension && `(${p.extension})`].filter(Boolean).join(" ")], // i18n-stored
    ] as const
  ).filter(([, value]) => value);

export function cardDefinition(
  p: IdPerson,
  firm: IdFirm,
  qr: string,
  photo?: string,
): TDocumentDefinitions {
  const centre = { alignment: "center" as const };
  const facts = [
    ["Sicil no", p.employeeNo], // i18n-stored
    ["İşe giriş", day(p.hireDate)], // i18n-stored
  ].filter(([, value]) => value);
  return {
    pageSize: { width: WIDTH, height: HEIGHT },
    pageMargins: [11, 0, 11, 0],
    background: (page) => ({
      canvas: [
        { type: "rect", x: 0, y: 0, w: WIDTH, h: page === 1 ? BAND : 5, color: firm.accent },
        // The logo stands on white: a firm's logo may be as dark as its colour.
        ...(page === 1
          ? ([{ type: "rect", x: 22, y: 9, w: WIDTH - 44, h: 24, r: 4, color: "#ffffff" }] as const)
          : []),
        ...(page === 1
          ? ([
              { type: "rect", x: (WIDTH - 80) / 2, y: 42, w: 80, h: 95, r: 8, color: "#ffffff" },
            ] as const)
          : []),
      ],
    }),
    content: [
      firm.logo
        ? { image: firm.logo, fit: [96, 18], ...centre, absolutePosition: { x: 11, y: 12 } }
        : {
            text: firm.name,
            bold: true,
            fontSize: 8,
            color: firm.accent,
            ...centre,
            absolutePosition: { x: 11, y: 16 },
          },
      photo
        ? {
            image: photo,
            cover: { width: 75, height: 90 },
            absolutePosition: { x: (WIDTH - 75) / 2, y: 44.5 },
          }
        : {
            text: initials(p),
            fontSize: 26,
            bold: true,
            color: firm.accent,
            ...centre,
            absolutePosition: { x: 11, y: 72 },
          },
      {
        stack: [
          { text: `${p.firstName} ${p.lastName}`, bold: true, fontSize: 11.5 },
          { text: p.title, bold: true, fontSize: 7.5, margin: [0, 3, 0, 0] },
          { text: p.department, fontSize: 7.5, color: MUTED },
        ],
        ...centre,
        // Below the photo, whatever its own height.
        margin: [0, 145, 0, 0],
      },
      {
        absolutePosition: { x: 11, y: 210 },
        stack: [
          {
            canvas: [
              {
                type: "line",
                x1: 0,
                y1: 0,
                x2: WIDTH - 22,
                y2: 0,
                lineWidth: 0.6,
                lineColor: LINE,
              },
            ],
          },
          {
            margin: [0, 5, 0, 0],
            columns: facts.map(([label, value]) => ({
              width: "*",
              ...centre,
              stack: [
                { text: label!, fontSize: 6, color: MUTED },
                { text: value!, fontSize: 8, bold: true },
              ],
            })),
          },
        ],
      },
      {
        text: "Okutun, rehbere eklensin" /* i18n-stored */,
        bold: true,
        fontSize: 8,
        ...centre,
        pageBreak: "before",
        margin: [0, 18, 0, 8],
      },
      { svg: qr, fit: [100, 100], ...centre },
      // A table without rows cannot be laid out: someone may have no number or address at all.
      ...(contacts(p, firm).length
        ? [
            {
              margin: [0, 9, 0, 0],
              table: {
                widths: [28, "*"],
                body: contacts(p, firm).map(([label, value]) => [
                  { text: label, color: MUTED },
                  { text: value, alignment: "right" as const },
                ]),
              },
              layout: {
                hLineWidth: (i) => (i === 0 ? 0 : 0.6),
                vLineWidth: () => 0,
                hLineColor: () => LINE,
                paddingLeft: () => 0,
                paddingRight: () => 0,
              },
              fontSize: 6.5,
            },
          ]
        : []),
      {
        text: legal(firm.name),
        fontSize: 5,
        color: MUTED,
        ...centre,
        absolutePosition: { x: 11, y: 226 },
      },
    ],
    info: { title: `${p.firstName} ${p.lastName}`, author: firm.name },
    defaultStyle: { font: t("Plex"), color: INK, lineHeight: 1.15 },
  };
}

/** One face on screen: paper in either theme, the same as the PDF. */
function Face({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex aspect-[54/86] w-full max-w-56 flex-col items-center overflow-hidden rounded-card border border-border bg-white px-4 pb-3 text-center text-neutral-900 shadow-(--shadow-control)">
      {children}
    </div>
  );
}

async function load(tenantId: string, tenantName: string): Promise<IdFirm> {
  const [frame, profile] = await Promise.all([
    loadFrame(tenantId, tenantName),
    supabase.from("tenant_profiles").select("phone").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  return {
    name: frame.legalName ?? frame.firm,
    phone: (profile.data as { phone?: string | null } | null)?.phone ?? "",
    accent: frame.style.accent,
    logo: frame.logo,
  };
}

export function IdCardDialog({
  tenantId,
  tenantName,
  person,
  onClose,
}: {
  tenantId: string;
  tenantName: string;
  person: IdPerson;
  onClose: () => void;
}) {
  const [ready, setReady] = useState<{ firm: IdFirm; qr: string }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = `${person.firstName} ${person.lastName}`;

  // Read once, when the dialog opens: it covers the card it was opened from.
  const [subject] = useState(person);
  useEffect(() => {
    let live = true;
    load(tenantId, tenantName)
      .then(async (firm) => ({ firm, qr: await qrSvg(vcard(subject, firm)) }))
      .then(
        (r) => live && setReady(r),
        () => live && setFailed(true),
      );
    return () => {
      live = false;
    };
  }, [tenantId, tenantName, subject]);

  async function download() {
    if (!ready) return;
    setBusy(true);
    try {
      let photo: string | undefined;
      if (person.photoUrl)
        photo = await pictureDataUrl(await (await fetch(person.photoUrl)).blob(), 320);
      const blob = await pdfBlob(cardDefinition(person, ready.firm, ready.qr, photo));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kimlik-karti-${person.employeeNo}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("Kimlik kartı hazırlanamadı. Yeniden deneyin."));
    }
    setBusy(false);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CircleUserRound}
        title={t("Kimlik kartı")}
        description={t("QR kodu okutan kişi iş bilgilerini rehberine ekler.")}
        className="sm:max-w-xl"
      >
        <div className="flex flex-col gap-5">
          {failed && <Alert>{t("Kimlik kartı hazırlanamadı. Yeniden deneyin.")}</Alert>}
          {!ready && !failed && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
          {ready && (
            <div className="grid justify-items-center gap-4 sm:grid-cols-2">
              <Face>
                <span
                  aria-hidden
                  className="absolute inset-x-0 top-0 h-[36%]"
                  style={{ background: ready.firm.accent }}
                />
                <span className="relative mt-3 flex h-8 max-w-full items-center rounded-md bg-white px-3">
                  {ready.firm.logo ? (
                    <img src={ready.firm.logo} alt={ready.firm.name} className="max-h-6" />
                  ) : (
                    <span className="truncate text-xs font-semibold">{ready.firm.name}</span>
                  )}
                </span>
                {person.photoUrl ? (
                  <img
                    src={person.photoUrl}
                    alt=""
                    className="relative mt-3 aspect-[5/6] w-1/2 rounded-lg border-4 border-white object-cover"
                  />
                ) : (
                  <span className="relative mt-3 grid aspect-[5/6] w-1/2 place-items-center rounded-lg border-4 border-white bg-neutral-100 text-3xl font-semibold">
                    {initials(person)}
                  </span>
                )}
                <p className="mt-2 leading-tight font-semibold">{name}</p>
                <p className="text-xs font-medium">{person.title}</p>
                <p className="text-xs text-neutral-500">{person.department}</p>
                <dl className="mt-auto flex w-full border-t border-neutral-200 pt-2">
                  {[
                    ["Sicil no", person.employeeNo], // i18n-stored
                    ["İşe giriş", day(person.hireDate)], // i18n-stored
                  ].map(([label, value]) => (
                    <div key={label} className="flex-1">
                      <dt className="text-[0.625rem] text-neutral-500">{label}</dt>
                      <dd className="text-xs font-semibold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Face>
              <Face>
                <span
                  aria-hidden
                  className="absolute inset-x-0 top-0 h-1.5"
                  style={{ background: ready.firm.accent }}
                />
                <p className="mt-5 mb-2 text-xs font-semibold">
                  {"Okutun, rehbere eklensin" /* i18n-stored */}
                </p>
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(ready.qr)}`}
                  alt={t("Rehbere ekleme QR kodu")}
                  className="w-2/3"
                />
                <ul className="mt-3 w-full divide-y divide-neutral-200 text-[0.625rem]">
                  {contacts(person, ready.firm).map(([label, value]) => (
                    <li key={label} className="flex justify-between gap-2 py-1">
                      <span className="text-neutral-500">{label}</span>
                      <span className="truncate">{value}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-auto text-[0.5625rem] text-neutral-500">
                  {legal(ready.firm.name)}
                </p>
              </Face>
            </div>
          )}
          <Button className="self-end" disabled={!ready || busy} onClick={() => void download()}>
            <Download />
            {t("PDF indir")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
