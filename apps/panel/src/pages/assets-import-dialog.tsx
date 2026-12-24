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
    { sheet: "Zimmet", data: [head], columns, stickyRowsCount: 1 },
    {
      sheet: "Örnek",
      data: [
        head,
        ["ZMT-001", "Lenovo ThinkPad E14", "Bilgisayar", "PF3K9A21"],
        ["ZMT-002", "Depo anahtarı", "Anahtar", null],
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
    if (parsed.length === 0) return setAlert("Listede kalem bulunamadı.");
    setAlert(undefined);
    setSource(from);
    setRows(parsed);
  }

  async function read(file: File | undefined) {
    if (!file) return;
    setAlert(undefined);
    if (file.size > MAX_BYTES) return setAlert("Dosya çok büyük. En çok 2 MB olabilir.");
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        show((await readSheet(file)) as CellValue[][], file.name);
      } else if (/\.(csv|txt)$/i.test(file.name))
        show(textCells(decodeCsv(await file.arrayBuffer())), file.name);
      else setAlert("Bu dosya türü okunamıyor. Excel (.xlsx) ya da CSV dosyası seçin.");
    } catch {
      setAlert("Dosya okunamadı. Şablondaki gibi bir Excel dosyası seçin.");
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
      toast.success(`${data as number} kalem eklendi`);
      return onClose(true);
    }
    // "Satır 3: …" counts the rows that were sent; the person sees the row of the file.
    const m = /^Satır (\d+): (.+)$/.exec(error.message);
    const bad = m && ready[Number(m[1]) - 1];
    if (!bad) return setAlert("Kalemler eklenemedi. Tekrar deneyin.");
    setRows((all) => all!.map((r) => (r === bad ? { ...r, error: m[2] } : r)));
    setAlert("Bir satır kabul edilmedi, hiçbir kalem eklenmedi. Kalanları eklemek için onaylayın.");
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={Upload}
        title="Toplu kalem ekle"
        description={
          rows
            ? "Listeyi kontrol edin. Onaylayana kadar hiçbir şey kaydedilmez."
            : "Hazır listenizi yükleyin, kaydetmeden önce her satırı göreceksiniz."
        }
        className="sm:max-w-3xl"
        footer={
          rows && (
            <>
              <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
                Vazgeç
              </Button>
              <Button
                onClick={() => void run()}
                disabled={busy || ready.length === 0 || ready.length > MAX_ROWS}
              >
                {busy ? "Ekleniyor…" : `${ready.length} kalemi ekle`}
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
                {ready.length} kalem hazır
              </Badge>
              {broken > 0 && (
                <Badge tone="danger" dot>
                  {broken} satır eklenmeyecek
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
                Başka liste seç
              </Button>
            </div>
            {ready.length > MAX_ROWS && (
              <Alert title={`Tek seferde en çok ${MAX_ROWS} kalem eklenir`}>
                Listeyi bölüp ayrı ayrı yükleyin.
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
                {over ? "Bırakın, okuyalım" : "Dosyanızı buraya sürükleyin"}
              </p>
              <p className="text-sm text-foreground-muted">
                Excel ya da CSV. Zimmet no ve ad gerekli, kategori ve seri no isteğe bağlı.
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
                    Dosya seç
                  </label>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void downloadTemplate().catch(() => setAlert("Şablon indirilemedi."))
                  }
                >
                  <Download />
                  Şablonu indir
                </Button>
              </div>
            </div>
            <Field
              label="Ya da tablodan kopyalayıp yapıştırın"
              hint="Sütun sırası: zimmet no, ad, kategori, seri no."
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
                    show(textCells(pasted), "Yapıştırılan liste");
                  }}
                />
              )}
            </Field>
            {text.trim() && (
              <Button
                variant="secondary"
                className="self-end"
                onClick={() => show(textCells(text), "Yapıştırılan liste")}
              >
                Listeyi göster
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
      aria-label="Eklenecek kalemler"
      className="max-h-[min(24rem,48dvh)] overflow-auto rounded-card border border-border"
    >
      <table className="w-full min-w-136 text-left text-sm">
        <thead className="sticky top-0 bg-surface text-[0.8125rem] text-foreground-muted">
          <tr>
            {["Satır", "Zimmet no", "Ad", "Kategori", "Seri no"].map((h) => (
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
