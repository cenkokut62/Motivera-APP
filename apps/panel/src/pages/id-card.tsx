/**
 * The digital personnel ID card: a preview and a PDF at the size of a bank card, in the firm's colour.
 * Its QR adds the person to a phone's contacts: work details and their mobile number.
 */
import { t } from "@motivera/ui/i18n";
import { Alert, Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { CircleUserRound, Download } from "@motivera/ui/icons";
import type { TDocumentDefinitions } from "pdfmake/interfaces";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { pdfBlob, pictureDataUrl } from "./document-pdf";
import { loadFrame } from "./pdf-firm";
import { type IdFirm, type IdPerson, vcard } from "./id-vcard";

const qrSvg = (text: string) =>
  QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "M" });

/** ID-1, the size of a bank card, in points. */
const WIDTH = 242.6;
const HEIGHT = 153;
const INK = "#1c1c1f";
const MUTED = "#66666e";

export function cardDefinition(
  p: IdPerson,
  firm: IdFirm,
  qr: string,
  photo?: string,
): TDocumentDefinitions {
  return {
    pageSize: { width: WIDTH, height: HEIGHT },
    pageMargins: [12, 16, 12, 8],
    background: {
      canvas: [{ type: "rect", x: 0, y: 0, w: WIDTH, h: 6, color: firm.accent }],
    },
    content: [
      firm.logo
        ? { image: firm.logo, fit: [110, 22] }
        : { text: firm.name, bold: true, fontSize: 10, color: firm.accent },
      {
        margin: [0, 10, 0, 0],
        columnGap: 9,
        columns: [
          photo
            ? { width: 58, image: photo, fit: [58, 58] }
            : { width: 58, text: `${p.firstName[0] ?? ""}${p.lastName[0] ?? ""}`, fontSize: 22 },
          {
            width: "*",
            stack: [
              { text: `${p.firstName} ${p.lastName}`, bold: true, fontSize: 11 },
              { text: p.title, fontSize: 8, margin: [0, 2, 0, 0] },
              { text: p.department, fontSize: 8, color: MUTED },
              { text: p.mobile, fontSize: 8, margin: [0, 4, 0, 0] },
              {
                text: `Sicil no ${p.employeeNo}` /* i18n-stored */,
                fontSize: 8,
                bold: true,
                margin: [0, 6, 0, 0],
              },
            ],
          },
          { width: 52, svg: qr, fit: [52, 52] },
        ],
      },
    ],
    info: { title: `${p.firstName} ${p.lastName}`, author: firm.name },
    defaultStyle: { font: t("Plex"), color: INK, lineHeight: 1.15 },
  };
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
        className="sm:max-w-md"
      >
        <div className="flex flex-col gap-5">
          {failed && <Alert>{t("Kimlik kartı hazırlanamadı. Yeniden deneyin.")}</Alert>}
          {!ready && !failed && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
          {ready && (
            // Paper, in either theme: the PDF looks like this.
            <div
              className="flex aspect-[1586/1000] w-full flex-col justify-between overflow-hidden rounded-card border border-border bg-white p-4 text-neutral-900 shadow-(--shadow-control)"
              style={{ borderTop: `6px solid ${ready.firm.accent}` }}
            >
              {ready.firm.logo ? (
                <img src={ready.firm.logo} alt={ready.firm.name} className="h-7 self-start" />
              ) : (
                <p className="text-sm font-semibold" style={{ color: ready.firm.accent }}>
                  {ready.firm.name}
                </p>
              )}
              <div className="flex items-end gap-3">
                {person.photoUrl ? (
                  <img src={person.photoUrl} alt="" className="size-24 rounded-md object-cover" />
                ) : (
                  <span className="grid size-24 place-items-center rounded-md bg-neutral-100 text-2xl font-semibold">
                    {`${person.firstName[0] ?? ""}${person.lastName[0] ?? ""}`}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="leading-tight font-semibold">{name}</p>
                  <p className="truncate text-xs">{person.title}</p>
                  <p className="truncate text-xs text-neutral-500">{person.department}</p>
                  <p className="mt-1 text-xs">{person.mobile}</p>
                  <p className="mt-2 text-xs font-semibold">
                    {`Sicil no ${person.employeeNo}` /* i18n-stored */}
                  </p>
                </div>
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(ready.qr)}`}
                  alt={t("Rehbere ekleme QR kodu")}
                  className="size-20"
                />
              </div>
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
