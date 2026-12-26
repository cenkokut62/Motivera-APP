import { storedLocale } from "@motivera/ui/i18n";
import { serverText } from "@motivera/shared";
import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Illustration,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Download, FileText, Upload } from "@motivera/ui/icons";
import { useMemo, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  ASSET_COLUMNS,
  type AssetRow,
  MAX_ROWS,
  decodeCsv,
  parseAssets,
  tagKey,
  textCells,
} from "./assets-import";
import type { Item } from "./assets-page";
import type { CellValue } from "./employee-import";

const FILE_ID = "zimmet-dosyasi";
const MAX_BYTES = 2_000_000;

async function downloadTemplate() {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const head = ASSET_COLUMNS.map((value) => ({ value, fontWeight: "bold" as const }));
  const columns = [18, 34, 20, 22].map((width) => ({ width }));
  await writeXlsxFile([
    { sheet: t("Zimmet"), data: [head], columns, stickyRowsCount: 1 },
    {
      sheet: t("Örnek"),
      data: [
        head,
        ["ZMT-001", t("Lenovo ThinkPad E14"), t("Bilgisayar"), "PF3K9A21"],
        ["ZMT-002", t("Depo anahtarı"), t("Anahtar"), null],
      ],
      columns,
    },
  ]).toFile("motivera-zimmet-sablonu.xlsx");
}

/** Bulk entry: a file or a pasted table, then every row is shown before anything is saved. */
export function ImportDialog({
  items,
  onClose,
}: {
  items: Item[];
  onClose: (done: boolean) => void;
}) {
  const panel = usePanel();
  const taken = useMemo(() => new Set(items.map((a) => tagKey(a.tag))), [items]);
  const [rows, setRows] = useState<AssetRow[] | null>(null);
  const [source, setSource] = useState("");
  const [text, setText] = useState("");
  const [alert, setAlert] = useState<string>();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = rows?.filter((r) => !r.error) ?? [];
  const broken = (rows?.length ?? 0) - ready.length;

  function show(cells: CellValue[][], from: string) {
    const parsed = parseAssets(cells, taken);
    if (parsed.length === 0) return setAlert(t("Listede kalem bulunamadı."));
    setAlert(undefined);
    setSource(from);
    setRows(parsed);
  }

  async function read(file: File | undefined) {
    if (!file) return;
    setAlert(undefined);
    if (file.size > MAX_BYTES) return setAlert(t("Dosya çok büyük. En çok 2 MB olabilir."));
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        show((await readSheet(file)) as CellValue[][], file.name);
      } else if (/\.(csv|txt)$/i.test(file.name))
        show(textCells(decodeCsv(await file.arrayBuffer())), file.name);
      else setAlert(t("Bu dosya türü okunamıyor. Excel (.xlsx) ya da CSV dosyası seçin."));
    } catch {
      setAlert(t("Dosya okunamadı. Şablondaki gibi bir Excel dosyası seçin."));
    }
  }

  async function run() {
    setBusy(true);
    setAlert(undefined);
    const { data, error } = await supabase.rpc("import_assets", {
      p_tenant_id: panel.tenantId,
      p_rows: ready.map(({ tag, name, category, serial_no }) => ({
        tag,
        name,
        category,
        serial_no,
      })),
    });
    setBusy(false);
    if (!error) {
      toast.success(t("{count} kalem eklendi", { count: data as number }));
      return onClose(true);
    }
    // "Satır 3: …" counts the rows that were sent; the person sees the row of the file.
    const m = /^Satır (\d+): (.+)$/.exec(error.hint || error.message);
    const bad = m && ready[Number(m[1]) - 1];
    if (!bad) return setAlert(t("Kalemler eklenemedi. Tekrar deneyin."));
    setRows((all) =>
      all!.map((r) => (r === bad ? { ...r, error: serverText(m[2]!, storedLocale()) } : r)),
    );
    setAlert(
      t("Bir satır kabul edilmedi, hiçbir kalem eklenmedi. Kalanları eklemek için onaylayın."),
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={Upload}
        title={t("Toplu kalem ekle")}
        description={
          rows
            ? t("Listeyi kontrol edin. Onaylayana kadar hiçbir şey kaydedilmez.")
            : t("Hazır listenizi yükleyin, kaydetmeden önce her satırı göreceksiniz.")
        }
        className="sm:max-w-3xl"
        footer={
          rows && (
            <>
              <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
                {t("Vazgeç")}
              </Button>
              <Button
                onClick={() => void run()}
                disabled={busy || ready.length === 0 || ready.length > MAX_ROWS}
              >
                {busy ? t("Ekleniyor…") : t("{count} kalemi ekle", { count: ready.length })}
              </Button>
            </>
          )
        }
      >
        {alert && <Alert>{alert}</Alert>}
        {rows ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <FileText aria-hidden className="size-4 text-foreground-muted" />
              <span className="min-w-0 truncate font-medium">{source}</span>
              <Badge tone="success" dot>
                {t("{count} kalem hazır", { count: ready.length })}
              </Badge>
              {broken > 0 && (
                <Badge tone="danger" dot>
                  {t("{count} satır eklenmeyecek", { count: broken })}
                </Badge>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                disabled={busy}
                onClick={() => {
                  setRows(null);
                  setAlert(undefined);
                }}
              >
                {t("Başka liste seç")}
              </Button>
            </div>
            {ready.length > MAX_ROWS && (
              <Alert title={t("Tek seferde en çok {MAX_ROWS} kalem eklenir", { MAX_ROWS })}>
                {t("Listeyi bölüp ayrı ayrı yükleyin.")}
              </Alert>
            )}
            <RowTable rows={rows} />
          </>
        ) : (
          <>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void read(e.dataTransfer.files[0]);
              }}
              className={cn(
                "flex flex-col items-center gap-1 rounded-card border border-dashed px-5 py-6 text-center transition-colors",
                "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring",
                over ? "border-primary bg-accent-soft/60" : "border-border-strong/50 bg-surface",
              )}
            >
              <Illustration name="import" className="mb-3 w-52" />
              <p className="font-heading text-base font-semibold tracking-[-0.01em]">
                {over ? t("Bırakın, okuyalım") : t("Dosyanızı buraya sürükleyin")}
              </p>
              <p className="text-sm text-foreground-muted">
                {t("Excel ya da CSV. Zimmet no ve ad gerekli, kategori ve seri no isteğe bağlı.")}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <input
                  id={FILE_ID}
                  type="file"
                  accept=".xlsx,.csv,.txt"
                  className="sr-only"
                  onChange={(e) => {
                    void read(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <Button asChild>
                  <label htmlFor={FILE_ID} className="cursor-pointer">
                    <Upload />
                    {t("Dosya seç")}
                  </label>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void downloadTemplate().catch(() => setAlert(t("Şablon indirilemedi.")))
                  }
                >
                  <Download />
                  {t("Şablonu indir")}
                </Button>
              </div>
            </div>
            <Field
              label={t("Ya da tablodan kopyalayıp yapıştırın")}
              hint={t("Sütun sırası: zimmet no, ad, kategori, seri no.")}
            >
              {(p) => (
                <Textarea
                  {...p}
                  rows={3}
                  className="min-h-20"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onPaste={(e) => {
                    // A pasted table goes straight to the preview; into typed text it is a plain paste.
                    if (text.trim()) return;
                    e.preventDefault();
                    const pasted = e.clipboardData.getData("text/plain");
                    setText(pasted);
                    show(textCells(pasted), t("Yapıştırılan liste"));
                  }}
                />
              )}
            </Field>
            {text.trim() && (
              <Button
                variant="secondary"
                className="self-end"
                onClick={() => show(textCells(text), t("Yapıştırılan liste"))}
              >
                {t("Listeyi göster")}
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RowTable({ rows }: { rows: AssetRow[] }) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={t("Eklenecek kalemler")}
      className="max-h-[min(24rem,48dvh)] overflow-auto rounded-card border border-border"
    >
      <table className="w-full min-w-136 text-left text-sm">
        <thead className="sticky top-0 bg-surface text-[0.8125rem] text-foreground-muted">
          <tr>
            {[
              t("Satır"),
              t("Zimmet no"),
              t("Ad", undefined, "item"),
              t("Kategori"),
              t("Seri no"),
            ].map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => (
            <tr key={r.line} className={cn("align-top", r.error && "bg-danger/[0.05]")}>
              <td className="px-3 py-2 text-foreground-muted tabular-nums">{r.line}</td>
              <td className="max-w-40 px-3 py-2 font-medium break-words tabular-nums">
                {r.tag || "—"}
              </td>
              <td className="max-w-64 px-3 py-2 break-words">
                {r.name || "—"}
                {r.error && (
                  <span className="mt-0.5 block text-[0.8125rem] font-medium text-danger">
                    {r.error}
                  </span>
                )}
              </td>
              <td className="max-w-40 px-3 py-2 break-words">{r.category || "—"}</td>
              <td className="max-w-40 px-3 py-2 break-words">{r.serial_no || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
