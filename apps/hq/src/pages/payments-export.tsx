import {
  accountingRows,
  type AccountingRow,
  type CardExport,
  type TransferExport,
} from "@motivera/shared";
import { Button, toast } from "@motivera/ui";
import { FileText } from "lucide-react";
import { useState } from "react";
import { BFF_URL, supabase } from "../lib/supabase";

/** The last 24 months, newest first; a select, since month inputs are not the same in every browser. */
function months(): [string, string][] {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(
    new Date(),
  );
  const [y, m] = today.split("-").map(Number) as [number, number];
  const name = new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return Array.from({ length: 24 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return [d.toISOString().slice(0, 7), name.format(d)];
  });
}

const COLUMNS: [string, number, (r: AccountingRow) => object | null][] = [
  ["Tarih", 12, (r) => ({ value: new Date(r.on), type: Date, format: "dd.mm.yyyy" })],
  ["Kanal", 8, (r) => ({ value: r.channel })],
  ["Tür", 10, (r) => ({ value: r.kind })],
  ["Firma", 28, (r) => ({ value: r.tenant })],
  ["Unvan", 34, (r) => ({ value: r.legalName })],
  ["Vergi no", 14, (r) => ({ value: r.taxNo })],
  ["Fatura no", 18, (r) => ({ value: r.invoice })],
  ["Paket", 16, (r) => ({ value: r.plan })],
  ["İade sebebi", 44, (r) => ({ value: r.reason })],
  ["Para birimi", 10, (r) => ({ value: r.currency })],
  ["Matrah", 14, (r) => money(r.net)],
  ["KDV", 14, (r) => money(r.tax)],
  ["Toplam", 14, (r) => money(r.total)],
];
const money = (kurus: number | null) =>
  kurus === null ? null : { value: kurus / 100, type: Number, format: "#,##0.00" };

/** The month as one Excel file; no file at all when either side cannot be read in full. */
async function download(month: string) {
  const { data: session } = await supabase.auth.getSession();
  const [db, res] = await Promise.all([
    supabase.rpc("hq_accounting_export", { p_month: `${month}-01` }),
    fetch(`${BFF_URL}/v1/hq/payments/card/export?month=${month}`, {
      headers: { authorization: `Bearer ${session.session?.access_token}` },
    }),
  ]);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "export");
  }
  if (db.error) throw new Error("export");
  const rows = accountingRows(db.data as TransferExport, (await res.json()) as CardExport);
  if (!rows.length) return false;
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile([
    {
      sheet: month,
      data: [
        COLUMNS.map(([value]) => ({ value, fontWeight: "bold" as const })),
        ...rows.map((r) => COLUMNS.map(([, , cell]) => cell(r))),
      ],
      columns: COLUMNS.map(([, width]) => ({ width })),
      stickyRowsCount: 1,
    },
  ]).toFile(`motivera-muhasebe-${month}.xlsx`);
  return true;
}

export function AccountingExport() {
  const [options] = useState(months);
  const [month, setMonth] = useState(options[0]![0]);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      if (!(await download(month))) toast.info("Bu ayda kayıt yok.");
    } catch (err) {
      toast.error(
        (err as Error).message === "polar_scope"
          ? "Döküm alınamadı: Polar anahtarının sipariş ya da iade okuma izni yok."
          : "Döküm alınamadı; dosya oluşturulmadı. Biraz sonra tekrar deneyin.",
      );
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Döküm ayı"
        value={month}
        onChange={(ev) => setMonth(ev.target.value)}
        className="h-9 rounded-control border border-border bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring"
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      <Button variant="secondary" disabled={busy} onClick={() => void run()}>
        <FileText />
        Muhasebe dökümü (Excel)
      </Button>
    </div>
  );
}
