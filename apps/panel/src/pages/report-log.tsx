import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Badge,
  columnHelper,
  DataTable,
  type DataTableColumn,
  facetFilter,
  rangeFilter,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { REPORTS } from "./report-defs";
import { dayOf } from "./report-filter";
import { Person } from "./report-people";

interface Entry {
  id: number;
  employee_id: string | null;
  who: string;
  report: string;
  format: string;
  row_count: number;
  scope: string;
  created_at: string;
}

// Names of file formats, the same in every language.
const FORMAT: Record<string, string> = { xlsx: "Excel" /* i18n-stored */, pdf: "PDF", csv: "CSV" };
const when = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "short", timeStyle: "short" });
const titleOf = (id: string) => REPORTS.find((r) => r.id === id)?.title ?? id;

const column = columnHelper<Entry>();
const COLUMNS: DataTableColumn<Entry>[] = [
  column.accessor("who", {
    header: t("Kim"),
    sortFn: "text",
    filterFn: facetFilter,
    cell: (c) => (
      <Person name={c.getValue()} id={c.row.original.employee_id ?? undefined} size={32} />
    ),
  }),
  column.accessor((e) => titleOf(e.report), {
    id: "report",
    header: t("Rapor"),
    sortFn: "text",
    filterFn: facetFilter,
  }),
  column.accessor((e) => FORMAT[e.format] ?? e.format, {
    id: "format",
    header: t("Biçim"),
    filterFn: facetFilter,
    cell: (c) => <Badge>{c.getValue()}</Badge>,
  }),
  column.accessor("row_count", { header: t("Satır") }),
  column.accessor("scope", { header: t("Kapsam"), sortFn: "text" }),
  column.accessor((e) => dayOf(e.created_at), {
    id: "created_at",
    header: t("Tarih"),
    filterFn: rangeFilter,
    cell: (c) => when.format(new Date(c.row.original.created_at)),
  }),
];

/** Who downloaded which report: one's own lines, everyone's with the audit permission. */
export function ReportLog() {
  const panel = usePanel();
  const [rows, setRows] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void supabase.rpc("report_export_list", { p_tenant_id: panel.tenantId }).then((r) => {
      if (r.error) setFailed(true);
      setRows((r.data as Entry[] | null) ?? []);
    });
  }, [panel.tenantId]);

  const options = (pick: (e: Entry) => string) =>
    [...new Set((rows ?? []).map(pick))].map((v) => ({ value: v, label: v }));
  if (failed)
    return (
      <p className="text-sm text-foreground-muted">{t("Geçmiş yüklenemedi. Sayfayı yenileyin.")}</p>
    );
  return (
    <DataTable
      flush
      caption={t("İndirme geçmişi")}
      note={t("Kim, hangi raporu, hangi biçimde indirdi. Aranan metin ve satırlar kaydedilmez.")}
      data={rows ?? []}
      loading={!rows}
      columns={COLUMNS}
      getRowId={(e) => String(e.id)}
      pageSize={15}
      search={{ placeholder: t("Kişi ya da rapor"), text: (e) => `${e.who} ${titleOf(e.report)}` }}
      filters={[
        { column: "who", title: t("Kim"), options: options((e) => e.who) },
        { column: "report", title: t("Rapor"), options: options((e) => titleOf(e.report)) },
        { column: "format", title: t("Biçim"), options: options((e) => FORMAT[e.format]!) },
        { column: "created_at", title: t("Tarih"), type: "date" },
      ]}
      empty={{ title: t("Henüz indirme yok") }}
    />
  );
}
