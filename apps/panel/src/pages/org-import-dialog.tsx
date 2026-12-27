import { msg, t } from "@motivera/ui/i18n";
import { Alert, Badge, Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { Download, FileText, Upload } from "@motivera/ui/icons";
import { useRef, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import type { CellValue } from "./employee-import";
import { ORG_COLUMNS, type ParsedOrg, parseOrgSheet } from "./org-import";
import type { OrgData } from "./organization";

const ADDS = [
  ["organizations", msg("{count} organizasyon")],
  ["departments", msg("{count} departman")],
  ["teams", msg("{count} ekip")],
  ["locations", msg("{count} lokasyon")],
  ["positions", msg("{count} pozisyon")],
] as const;

/** Excel import of the structure (doc §4): one transaction, insert only. */
export function OrgImportDialog({
  open,
  onClose,
  panel,
  data,
}: {
  open: boolean;
  onClose: () => void;
  panel: PanelState;
  data: OrgData;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<(ParsedOrg & { file: string }) | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const broken = sheet?.rows.filter((r) => r.errors.length) ?? [];
  const adds = sheet
    ? ADDS.filter(([k]) => sheet.plan[k].length > 0).map(([k, text]) =>
        t(text, { count: sheet.plan[k].length }),
      )
    : [];

  function reset() {
    setSheet(null);
    setError(undefined);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function downloadTemplate() {
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    const headers = Object.values(ORG_COLUMNS);
    const depOf = new Map(data.departments.map((d) => [d.id, d]));
    const orgName = new Map(data.organizations.map((o) => [o.id, o.name]));
    const current = data.positions
      .filter((p) => !p.seat)
      .map((p) => {
        const d = depOf.get(p.department_id);
        return [orgName.get(d?.organization_id ?? "") ?? "", d?.name ?? "", p.name];
      });
    await writeXlsxFile([
      {
        sheet: t("Yapı"),
        data: [headers.map((value) => ({ value, fontWeight: "bold" as const }))],
        columns: headers.map((h) => ({ width: Math.max(16, h.length + 6) })),
        stickyRowsCount: 1,
      },
      {
        sheet: t("Mevcut pozisyonlar"),
        data: [
          [t("Organizasyon"), t("Departman"), t("Pozisyon")].map((value) => ({
            value,
            fontWeight: "bold" as const,
          })),
          ...current.map((r) => r.map((value) => ({ value }))),
        ],
        columns: [{ width: 24 }, { width: 24 }, { width: 32 }],
      },
    ]).toFile("motivera-organizasyon-sablonu.xlsx");
  }

  async function read(file: File | undefined) {
    if (!file) return;
    reset();
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const parsed = parseOrgSheet((await readSheet(file)) as CellValue[][], data);
      if (!parsed.missing.length && !parsed.rows.length)
        return setError(t("Dosyada satır bulunamadı."));
      setSheet({ ...parsed, file: file.name });
    } catch {
      setError(t("Dosya okunamadı. Şablondaki gibi bir .xlsx dosyası seçin."));
    }
  }

  async function run() {
    if (!sheet) return;
    setBusy(true);
    const { error: e } = await supabase.rpc("import_org_structure", {
      p_tenant_id: panel.tenantId,
      p_plan: sheet.plan,
    });
    setBusy(false);
    if (e)
      return setError(
        e.code === "P0001"
          ? t("{message}. Hiçbir kayıt eklenmedi.", { message: e.message })
          : e.code === "23505"
            ? t("Dosyadaki bir ad firmada başka bir kayıtta kullanılıyor. Hiçbir kayıt eklenmedi.")
            : t("Aktarım tamamlanamadı; hiçbir kayıt eklenmedi. Tekrar deneyin."),
      );
    toast.success(t("Organizasyon yapısı aktarıldı"), {
      description: adds.join(", "),
    });
    reset();
    onClose();
    panel.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && (reset(), onClose())}>
      <DialogContent
        icon={Upload}
        title={t("Excel'den yapı aktar")}
        description={t(
          "Departman, ekip, lokasyon ve pozisyonları tek dosyayla ekleyin. Var olan kayıtlar adıyla eşleşir ve değişmez; yalnızca yeniler eklenir.",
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
                  "Her satır bir pozisyondur. Yalnızca departman veya lokasyon yazılan satır onu ekler. “Üst departman” sütunu, departmanın neyin altında olduğunu söyler. Bağlı pozisyonun adı aynıysa “Pozisyon · Departman” yazın.",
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
                {t("Aktarım tek seferde yapılır: bir hata olursa hiçbir kayıt eklenmez.")}
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                id="yapi-excel"
                onChange={(e) => read(e.target.files?.[0])}
                disabled={busy}
              />
              <Button asChild variant="secondary" className="self-start" disabled={busy}>
                <label htmlFor="yapi-excel" className="cursor-pointer">
                  <Upload />
                  {sheet ? t("Başka dosya seç") : t("Dosya seç")}
                </label>
              </Button>
            </li>
          </ol>

          {error && <Alert>{error}</Alert>}

          {sheet && (
            <section aria-label={t("Önizleme")} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <FileText className="size-4 text-foreground-muted" aria-hidden />
                <span className="font-medium">{sheet.file}</span>
                {adds.length > 0 ? (
                  <Badge tone="success" dot>
                    {t("Yeni: {list}", { list: adds.join(", ") })}
                  </Badge>
                ) : (
                  !sheet.missing.length && (
                    <Badge tone="neutral">{t("Eklenecek yeni kayıt yok")}</Badge>
                  )
                )}
                {broken.length > 0 && (
                  <Badge tone="danger" dot>
                    {t("{count} satırda hata", { count: broken.length })}
                  </Badge>
                )}
              </div>
              {sheet.missing.length > 0 && (
                <Alert title={t("Zorunlu sütun eksik")}>
                  {t("{list}. Şablonu indirip sütun başlıklarını aynen kullanın.", {
                    list: sheet.missing.join(", "),
                  })}
                </Alert>
              )}
              {sheet.unknown.length > 0 && (
                <p className="text-[0.8125rem] text-foreground-muted">
                  {t("Tanınmayan sütunlar okunmadı: {list}.", { list: sheet.unknown.join(", ") })}
                </p>
              )}
              {broken.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-[0.8125rem] font-medium text-foreground-muted">
                    {t("Hatalı satırlar aktarılmaz")}
                  </h3>
                  <ul className="flex max-h-[min(16rem,40dvh)] flex-col divide-y divide-border overflow-y-auto rounded-card border border-border">
                    {broken.map((r) => (
                      <li
                        key={r.line}
                        className="grid grid-cols-[4.5rem_minmax(0,10rem)_1fr] gap-3 px-3 py-2 text-sm"
                      >
                        <span className="text-foreground-muted tabular-nums">
                          {t("Satır {line}", { line: String(r.line) })}
                        </span>
                        <span className="truncate font-medium">{r.label}</span>
                        <span className="text-danger">{r.errors.join(" · ")}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => (reset(), onClose())} disabled={busy}>
              {t("Vazgeç")}
            </Button>
            {sheet && (
              <Button onClick={run} disabled={busy || adds.length === 0}>
                {busy ? t("Aktarılıyor…") : t("Yapıyı aktar")}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
