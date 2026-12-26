import { rich, t } from "@motivera/ui/i18n";
import { Alert, Badge, Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { Download, FileText, Upload } from "@motivera/ui/icons";
import { useRef, useState } from "react";
import type { PanelState } from "../lib/panel";
import { ACCOUNT_ERRORS, accountPost } from "./account-notice";
import type { CardData } from "./employee-form";
import { type CellValue, type ParsedSheet, importHeaders, parseSheet } from "./employee-import";
import type { EmployeeRow } from "./employees";
import type { OrgData } from "./organization";
import { SeatNote } from "./seat-note";

const CHUNK = 25;
// Choices too long or too personal for the template's "Seçenekler" sheet.
const NO_LIST = new Set(["manager_employee_id", "deputy_employee_id"]);

type Failure = { error: string; code?: string; message?: string };
type Result = { id: string } | Failure;

function failure(r: Failure) {
  if (r.error === "save_failed") {
    if (r.code === "23505")
      return t("Sicil no veya cep telefonu firmada başka bir kartta kayıtlı.");
    return r.message || t("Kaydedilemedi.");
  }
  if (r.error === "validation") return t("Cep telefonu eksik veya geçersiz.");
  return ACCOUNT_ERRORS[r.error] ?? t("Kaydedilemedi.");
}

/** Excel import (PR 2.3, doc §6): cards and accounts per row; notices go later, in bulk. */
export function EmployeeImportDialog({
  open,
  onClose,
  panel,
  org,
  people,
}: {
  open: boolean;
  onClose: () => void;
  panel: PanelState;
  org: OrgData;
  people: EmployeeRow[];
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<(ParsedSheet & { file: string }) | null>(null);
  const [readError, setReadError] = useState<string>();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [finished, setFinished] = useState<{
    created: number;
    failed: { line: number; name: string; reason: string }[];
  } | null>(null);
  const data: CardData = { employee: null, personal: null, manager: null, people, org };
  const ready = sheet?.rows.filter((r) => r.errors.length === 0) ?? [];
  const broken = sheet?.rows.filter((r) => r.errors.length > 0) ?? [];
  const busy = progress !== null;

  function reset() {
    setSheet(null);
    setReadError(undefined);
    setFinished(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function downloadTemplate() {
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    const headers = importHeaders(org, data);
    const lists = headers.filter(
      (h) =>
        (h.spec.kind === "select" || h.spec.kind === "multi") &&
        h.spec.custom !== "person" &&
        !NO_LIST.has(h.spec.key),
    );
    const ctx = { form: {}, data, isNew: true } as never;
    const choices = lists.map((h) => (h.spec.options?.(ctx) ?? []).map(([, label]) => label));
    const depth = Math.max(0, ...choices.map((c) => c.length));
    await writeXlsxFile([
      {
        sheet: t("Personel"),
        data: [headers.map((h) => ({ value: h.title, fontWeight: "bold" as const }))],
        columns: headers.map((h) => ({ width: Math.max(14, h.title.length + 4) })),
        stickyRowsCount: 1,
      },
      {
        sheet: t("Seçenekler"),
        data: [
          lists.map((h) => ({ value: h.label, fontWeight: "bold" as const })),
          ...Array.from({ length: depth }, (_, i) => choices.map((c) => c[i] ?? null)),
        ],
        columns: lists.map(() => ({ width: 28 })),
      },
    ]).toFile("motivera-personel-sablonu.xlsx");
  }

  async function read(file: File | undefined) {
    if (!file) return;
    reset();
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const rows = (await readSheet(file)) as CellValue[][];
      const parsed = parseSheet(rows, data, {
        employeeNos: new Set(people.map((p) => p.employeeNo)),
      });
      if (parsed.rows.length === 0) return setReadError(t("Dosyada personel satırı bulunamadı."));
      setSheet({ ...parsed, file: file.name });
    } catch {
      setReadError(t("Dosya okunamadı. Şablondaki gibi bir .xlsx dosyası seçin."));
    }
  }

  async function run() {
    if (!sheet || sheet.missing.length) return;
    const failed: { line: number; name: string; reason: string }[] = [];
    let created = 0;
    setProgress({ done: 0, total: ready.length });
    for (let i = 0; i < ready.length; i += CHUNK) {
      const chunk = ready.slice(i, i + CHUNK);
      const { status, data: r } = await accountPost<{ results?: Result[] }>(
        `/v1/tenants/${encodeURIComponent(panel.slug)}/employees/import`,
        { rows: chunk.map((x) => x.payload) },
      );
      if (!r.results) {
        // The rest is not sent: the reason (rights, rate limit, server) applies to them too.
        const reason = ACCOUNT_ERRORS[String(status)] ?? t("Aktarım durdu. Tekrar deneyin.");
        for (const x of ready.slice(i)) failed.push({ line: x.line, name: x.name, reason });
        break;
      }
      r.results.forEach((res, j) => {
        if ("id" in res) created++;
        else failed.push({ line: chunk[j]!.line, name: chunk[j]!.name, reason: failure(res) });
      });
      setProgress({ done: Math.min(i + CHUNK, ready.length), total: ready.length });
    }
    setProgress(null);
    setSheet(null);
    setFinished({ created, failed });
    if (created) {
      toast.success(t("{count} personel kartı açıldı", { count: created }), {
        description: t("Geçici kodları Bildirimleri gönder ile gönderin."),
      });
      panel.refresh();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && (reset(), onClose())}>
      <DialogContent
        icon={Upload}
        title={t("Excel'den personel aktar")}
        description={t(
          "Her satır bir personel kartı ve giriş hesabı açar. Aktarımda bildirim gönderilmez; sonra Bildirimleri gönder ile geçici kodları gönderin.",
        )}
        className="sm:max-w-3xl"
      >
        <div className="flex flex-col gap-4">
          <ol className="grid gap-3 sm:grid-cols-2">
            <li className="flex flex-col gap-2 rounded-card border border-border p-4">
              <span className="text-[0.8125rem] font-medium text-foreground-muted">
                {t("1. Şablon")}
              </span>
              <p className="text-sm">
                {t(
                  "Sütunlar kart alanlarıdır; * işaretliler zorunludur. Liste alanlarının geçerli değerleri Seçenekler sayfasındadır.",
                )}
              </p>
              <Button variant="secondary" className="self-start" onClick={downloadTemplate}>
                <Download />
                {t("Şablonu indir")}
              </Button>
            </li>
            <li className="flex flex-col gap-2 rounded-card border border-border p-4">
              <span className="text-[0.8125rem] font-medium text-foreground-muted">
                {t("2. Dosya")}
              </span>
              <p className="text-sm">
                {t("Sicil numarası firmada zaten olan satır aktarılmaz. Mevcut kartlar değişmez.")}
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                id="personel-excel"
                onChange={(e) => read(e.target.files?.[0])}
                disabled={busy}
              />
              <Button asChild variant="secondary" className="self-start" disabled={busy}>
                <label htmlFor="personel-excel" className="cursor-pointer">
                  <Upload />
                  {sheet ? t("Başka dosya seç") : t("Dosya seç")}
                </label>
              </Button>
            </li>
          </ol>

          {readError && <Alert>{readError}</Alert>}

          {sheet && (
            <section aria-label={t("Önizleme")} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <FileText className="size-4 text-foreground-muted" aria-hidden />
                <span className="font-medium">{sheet.file}</span>
                <Badge tone="success" dot>
                  {t("{count} satır hazır", { count: ready.length })}
                </Badge>
                {broken.length > 0 && (
                  <Badge tone="danger" dot>
                    {t("{count} satırda hata", { count: broken.length })}
                  </Badge>
                )}
              </div>
              {sheet.missing.length > 0 && (
                <Alert title={t("Zorunlu sütun eksik")}>
                  {t("{columns}. Şablonu indirip sütun başlıklarını aynen kullanın.", {
                    columns: sheet.missing.join(", "),
                  })}
                </Alert>
              )}
              {sheet.unknown.length > 0 && (
                <p className="text-[0.8125rem] text-foreground-muted">
                  {t("Tanınmayan sütunlar okunmadı: {columns}.", {
                    columns: sheet.unknown.join(", "),
                  })}
                </p>
              )}
              {!busy && <SeatNote panel={panel} adding={ready.length} />}
              {broken.length > 0 && (
                <RowList
                  title={t("Hatalı satırlar aktarılmaz")}
                  rows={broken.map((r) => ({
                    line: r.line,
                    name: r.name,
                    reason: r.errors.join(" · "),
                  }))}
                />
              )}
            </section>
          )}

          {finished && (
            <section aria-live="polite" className="flex flex-col gap-3">
              <p className="text-sm">
                {rich("{total} kart ve hesap açıldı.", {
                  total: <strong>{finished.created}</strong>,
                })}
                {finished.failed.length > 0 &&
                  t(" {count} satır aktarılamadı.", { count: finished.failed.length })}
              </p>
              {finished.failed.length > 0 && (
                <RowList title={t("Aktarılamayan satırlar")} rows={finished.failed} />
              )}
            </section>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => (reset(), onClose())} disabled={busy}>
              {finished ? t("Kapat", undefined, "close") : t("Vazgeç")}
            </Button>
            {sheet && (
              <Button
                onClick={run}
                disabled={busy || ready.length === 0 || sheet.missing.length > 0}
              >
                {progress
                  ? t("Aktarılıyor… {done} / {total}", {
                      done: progress.done,
                      total: progress.total,
                    })
                  : t("{count} kişiyi aktar", { count: ready.length })}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RowList({
  title,
  rows,
}: {
  title: string;
  rows: { line: number; name: string; reason: string }[];
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-[0.8125rem] font-medium text-foreground-muted">{title}</h3>
      <ul className="flex max-h-[min(16rem,40dvh)] flex-col divide-y divide-border overflow-y-auto rounded-card border border-border">
        {rows.map((r) => (
          <li
            key={r.line}
            className="grid grid-cols-[4.5rem_minmax(0,10rem)_1fr] gap-3 px-3 py-2 text-sm"
          >
            <span className="text-foreground-muted tabular-nums">
              {t("Satır {line}", { line: String(r.line) })}
            </span>
            <span className="truncate font-medium">{r.name}</span>
            <span className="text-danger">{r.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
