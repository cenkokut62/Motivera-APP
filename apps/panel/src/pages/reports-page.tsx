import {
  Button,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Block,
  blockBodyClass,
  TableFrame,
} from "@motivera/ui";
import { ChartColumn } from "@motivera/ui/icons";
import type { PermissionKey } from "@motivera/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { downloadCsv } from "@motivera/ui/csv";
import { type ReportRow as Row, departmentsOf, filterReport } from "./report-filter";
import { PERIOD_LABEL, type Period, periodRange } from "./report-period";
import { SAVED_COLUMNS, type SavedReport, SaveReportDialog, SavedReports } from "./saved-reports";

interface Report {
  id: string;
  title: string;
  about: string;
  permission: PermissionKey;
  rpc: string;
  file: string;
  /** Takes a date range (p_from, p_to). */
  range?: true;
  columns: [key: string, label: string, map?: (v: unknown) => unknown][];
}

const dateFmt = new Intl.DateTimeFormat("tr-TR");
// A plain date as it is, a time as the day it falls on here.
const date = (v: unknown) =>
  v ? dateFmt.format(new Date(String(v).length > 10 ? String(v) : `${String(v)}T00:00:00`)) : "";
const RESULT: Record<string, string> = {
  waiting: "Bekliyor",
  approved: "Onaylandı",
  rejected: "Reddedildi",
  completed: "Tamamlandı",
  cancelled: "Geri çekildi",
  failed: "Hata",
};
const STATUS: Record<string, string> = {
  active: "Çalışıyor",
  on_leave: "İzinde",
  suspended: "Askıda",
  leaving: "Ayrılıyor",
  left: "Ayrıldı",
};
const CONTRACT: Record<string, string> = {
  indefinite: "Belirsiz süreli",
  fixed_term: "Belirli süreli",
  part_time: "Kısmi süreli",
  intern: "Stajyer",
  consultant: "Danışman",
};
const WORK: Record<string, string> = {
  office: "Ofis",
  hybrid: "Hibrit",
  remote: "Uzaktan",
  field: "Saha",
};
const lookup = (m: Record<string, string>) => (v: unknown) => m[String(v)] ?? "";
const num = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

const REPORTS: Report[] = [
  {
    id: "personel",
    title: "Personel listesi",
    about:
      "Herkes tek tabloda: bölüm, pozisyon, yönetici, durum ve tarihler. Maaş, banka ve kimlik bilgisi yoktur.",
    permission: "employees.view",
    rpc: "employee_report",
    file: "personel-listesi.csv",
    columns: [
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["department", "Bölüm"],
      ["position_name", "Pozisyon"],
      ["manager_name", "Yönetici"],
      ["status", "Durum", lookup(STATUS)],
      ["hire_date", "İşe giriş", date],
      ["leave_date", "Ayrılış", date],
      ["contract_type", "Sözleşme", lookup(CONTRACT)],
      ["work_mode", "Çalışma şekli", lookup(WORK)],
    ],
  },
  {
    id: "avans",
    title: "Avanslar",
    about: "Onaylanan, ödenen ve kapanan avanslar; kalan tutar.",
    permission: "advances.view",
    rpc: "advance_list",
    file: "avanslar.csv",
    columns: [
      ["employee_no", "Sicil"],
      ["name", "Ad soyad"],
      ["kind", "Tür", lookup({ salary: "Maaş", travel: "Seyahat", emergency: "Acil durum" })],
      ["amount", "Tutar", num],
      ["installments", "Taksit", num],
      [
        "status",
        "Durum",
        lookup({ approved: "Ödenecek", paid: "Ödendi", closed: "Kapandı", cancelled: "İptal" }),
      ],
      ["paid_on", "Ödeme tarihi", date],
      ["remaining", "Kalan", num],
    ],
  },
  {
    id: "izin",
    title: "Yıllık izin bakiyeleri",
    about: "Çalışanların kazandığı, kullandığı ve kalan yıllık izin günleri.",
    permission: "employees.leave.view",
    rpc: "leave_report",
    file: "izin-bakiyeleri.csv",
    columns: [
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["department", "Bölüm"],
      ["hire_date", "İşe giriş", date],
      ["accrued", "Hak edilen", num],
      ["adjusted", "Düzeltme", num],
      ["used", "Kullanılan", num],
      ["balance", "Kalan", num],
      ["next_accrual_on", "Sonraki hak", date],
    ],
  },
  {
    id: "devamsizlik",
    title: "Devamsızlık",
    about: "Elle işlenen gelmeme, geç gelme ve erken çıkma kayıtları. İzinler bu listede yoktur.",
    permission: "employees.leave.view",
    rpc: "absence_report",
    file: "devamsizlik.csv",
    range: true,
    columns: [
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["department", "Bölüm"],
      ["kind", "Tür", lookup({ no_show: "Gelmedi", late: "Geç geldi", left_early: "Erken çıktı" })],
      ["from_date", "Başlangıç", date],
      ["to_date", "Bitiş", date],
    ],
  },
  {
    id: "izin-kullanim",
    title: "İzin kullanımı",
    about:
      "Seçilen tarihlere denk gelen onaylanmış izinler: yıllık, mazeret, ücretsiz ve firmanızın diğer izin akışları. Gün sayısı talebin tamamı içindir.",
    permission: "employees.leave.view",
    rpc: "leave_usage_report",
    range: true,
    file: "izin-kullanimi.csv",
    columns: [
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["department", "Bölüm"],
      ["flow_name", "İzin"],
      ["from_date", "Başlangıç", date],
      ["to_date", "Bitiş", date],
      ["days", "İş günü", num],
      ["approved_at", "Onay tarihi", date],
    ],
  },
  {
    id: "tutar",
    title: "Avans ve masraf talepleri",
    about: "Seçilen tarihlerde açılan, formunda tutar olan bütün talepler ve sonuçları.",
    permission: "flows.view",
    rpc: "money_request_report",
    range: true,
    file: "avans-masraf-talepleri.csv",
    columns: [
      ["started_at", "Talep tarihi", date],
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["department", "Bölüm"],
      ["flow_name", "Talep"],
      ["detail", "Tür"],
      ["field_label", "Tutar alanı"],
      ["amount", "Tutar (TL)", num],
      ["state", "Sonuç", lookup(RESULT)],
      ["ended_at", "Sonuç tarihi", date],
    ],
  },
  {
    id: "butce",
    title: "Bölüm bütçesi kullanımı",
    about:
      "Masraf bütçesinin ne kadarı kullanıldı. Geçmiş aylar da bugünkü bütçeyle karşılaştırılır.",
    permission: "org.edit",
    rpc: "department_budget_report",
    range: true,
    file: "bolum-butcesi.csv",
    columns: [
      ["month", "Ay", (v) => String(v).slice(0, 7).split("-").reverse().join(".")],
      ["department", "Bölüm"],
      ["budget", "Bütçe (TL)", num],
      ["approved", "Onaylanan", num],
      ["waiting", "Onay bekleyen", num],
      ["remaining", "Kalan", num],
    ],
  },
  {
    id: "zimmet",
    title: "Zimmet durumu",
    about: "Her kalem, kimin üzerinde olduğu ve teslim onayı.",
    permission: "assets.manage",
    rpc: "list_assets",
    file: "zimmet-durumu.csv",
    columns: [
      ["tag", "Zimmet no"],
      ["name", "Kalem"],
      ["category", "Kategori"],
      ["serial_no", "Seri no"],
      [
        "status",
        "Durum",
        lookup({ in_stock: "Depoda", assigned: "Zimmetli", retired: "Kullanım dışı" }),
      ],
      ["holder_name", "Kimde"],
      ["assigned_at", "Veriliş", date],
      ["confirmed_at", "Teslim onayı", date],
    ],
  },
  {
    id: "evrak",
    title: "Evrak onayları",
    about: "Onay isteyen her evrak için kimin onayladığı, kimin onaylamadığı.",
    permission: "documents.manage",
    rpc: "document_ack_report",
    file: "evrak-onaylari.csv",
    columns: [
      ["title", "Evrak"],
      ["version", "Sürüm"],
      ["employee_no", "Sicil"],
      ["full_name", "Ad soyad"],
      ["acked_at", "Onay tarihi", date],
    ],
  },
];

const LIMIT = 2000;
// Radix items cannot carry "".
const ALL = "__all";

/** Raporlar: ready tables with CSV download; each one appears only for people who may read that data. */
export function ReportsPage() {
  const panel = usePanel();
  const mine = REPORTS.filter((r) => panel.permissions.has(r.permission));
  const [saved, setSaved] = useState<SavedReport[]>([]);
  // Opening a saved report starts its card again with those filters.
  const [opened, setOpened] = useState<{ view: SavedReport; nonce: number }>();
  // A report_ready message opens /raporlar?kayit=<id>.
  const [query, setQuery] = useSearchParams();
  const asked = query.get("kayit");

  const load = useCallback(
    () =>
      void supabase
        .from("saved_reports")
        .select(SAVED_COLUMNS)
        .eq("tenant_id", panel.tenantId)
        .order("created_at")
        .then(({ data }) => setSaved((data as SavedReport[] | null) ?? [])),
    [panel.tenantId],
  );
  useEffect(load, [load]);
  const open = (view: SavedReport) => setOpened((o) => ({ view, nonce: (o?.nonce ?? 0) + 1 }));
  useEffect(() => {
    const view = asked && saved.find((s) => s.id === asked);
    if (!view) return;
    open(view);
    setQuery({}, { replace: true });
  }, [asked, saved, setQuery]);

  const readable = saved.filter((s) => mine.some((r) => r.id === s.report));
  return (
    <Page
      title="Raporlar"
      description="Hazır tablolar. Ekranda önizleyin, Excel'de açılan CSV olarak indirin."
    >
      {mine.length === 0 ? (
        <p className="framed px-4 py-6 text-sm text-foreground-muted">
          Görebileceğiniz bir rapor yok. Raporlar, ilgili bilgiyi görme yetkisi olanlara açılır.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {readable.length > 0 && (
            <SavedReports
              items={readable}
              titleOf={(id) => mine.find((r) => r.id === id)?.title ?? ""}
              onOpen={open}
              onChanged={load}
            />
          )}
          {mine.map((r) => {
            const view = opened?.view.report === r.id ? opened.view : undefined;
            return (
              <ReportCard
                key={view ? `${r.id}:${opened?.nonce}` : r.id}
                report={r}
                view={view}
                onSaved={load}
              />
            );
          })}
        </div>
      )}
    </Page>
  );
}

function ReportCard({
  report,
  view,
  onSaved,
}: {
  report: Report;
  view?: SavedReport;
  onSaved: () => void;
}) {
  const panel = usePanel();
  const card = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (view) card.current?.scrollIntoView({ block: "start" });
  }, [view]);
  const [rows, setRows] = useState<Row[]>();
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<Period>(view?.period ?? "this_year");
  const [range, setRange] = useState(() =>
    view?.from_on && view.to_on
      ? { from: view.from_on, to: view.to_on }
      : periodRange(period === "custom" ? "this_year" : period),
  );
  const { from, to } = range;
  const [department, setDepartment] = useState(view?.department ?? "");
  const [person, setPerson] = useState(view?.person ?? "");
  const badRange = report.range && !(from && to && from <= to);
  useEffect(() => {
    setRows(undefined);
    setFailed(false);
    if (badRange) return;
    // Only the newest request may write: the range can change while one is on its way.
    let current = true;
    void supabase
      .rpc(report.rpc, {
        p_tenant_id: panel.tenantId,
        ...(report.range && { p_from: from, p_to: to }),
      })
      .then(({ data, error }) => {
        if (!current) return;
        if (error) setFailed(true);
        else setRows((data as Row[] | null) ?? []);
      });
    return () => {
      current = false;
    };
  }, [report, panel.tenantId, from, to, badRange]);

  const hasDepartment = report.columns.some((c) => c[0] === "department");
  const departments = rows ? departmentsOf(rows) : [];
  // A chosen department stays in the list when a new date range has no row for it.
  if (department && !departments.includes(department)) departments.unshift(department);
  const shown = rows && filterReport(rows, department, person);

  const cell = (row: Row, c: Report["columns"][number]) =>
    c[2] ? c[2](row[c[0]]) : (row[c[0]] ?? "");

  return (
    <Block
      ref={card}
      icon={ChartColumn}
      title={
        <>
          {report.title}
          {view && <span className="font-normal text-foreground-muted"> · {view.name}</span>}
        </>
      }
      note={report.about}
      action={
        <>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={badRange} onClick={() => setSaving(true)}>
              Kaydet
            </Button>
            <Button
              variant="secondary"
              disabled={!shown?.length}
              onClick={() =>
                shown &&
                downloadCsv(
                  report.file,
                  report.columns.map((c) => c[1]),
                  shown.map((r) => report.columns.map((c) => cell(r, c))),
                )
              }
            >
              CSV indir
            </Button>
          </div>
        </>
      }
      className="scroll-mt-20"
      bodyClassName={blockBodyClass}
    >
      <div className="flex flex-wrap gap-3">
        {report.range && (
          <Field label="Dönem" className="w-full sm:w-40">
            {(p) => (
              <Select
                value={period}
                onValueChange={(v) => {
                  setPeriod(v as Period);
                  if (v !== "custom") setRange(periodRange(v as Exclude<Period, "custom">));
                }}
              >
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PERIOD_LABEL).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
        )}
        {report.range && period === "custom" && (
          <>
            <Field label="Başlangıç" className="w-[calc(50%-0.375rem)] sm:w-40">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={from}
                  onChange={(e) => setRange({ from: e.target.value, to })}
                />
              )}
            </Field>
            <Field label="Bitiş" className="w-[calc(50%-0.375rem)] sm:w-40">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={to}
                  onChange={(e) => setRange({ from, to: e.target.value })}
                />
              )}
            </Field>
          </>
        )}
        {hasDepartment && (
          <Field label="Bölüm" className="w-full sm:w-52">
            {(p) => (
              <Select
                value={department || ALL}
                onValueChange={(v) => setDepartment(v === ALL ? "" : v)}
              >
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Tüm bölümler</SelectItem>
                  {departments.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
        )}
        {report.id !== "butce" && (
          <Field label="Kişi" className="w-full sm:w-52">
            {(p) => (
              <Input
                {...p}
                type="search"
                placeholder={report.id === "zimmet" ? "Ad soyad" : "Ad soyad ya da sicil"}
                value={person}
                maxLength={100}
                onChange={(e) => setPerson(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>
      {badRange ? (
        <p className="text-sm text-foreground-muted">
          Başlangıç ve bitiş tarihini seçin; bitiş, başlangıçtan önce olamaz.
        </p>
      ) : failed ? (
        <p className="text-sm text-foreground-muted">Rapor yüklenemedi. Sayfayı yenileyin.</p>
      ) : rows === undefined || shown === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          {report.range ? "Bu tarihlerde kayıt yok." : "Bu raporda henüz satır yok."}
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-foreground-muted">Bu filtreye uyan satır yok.</p>
      ) : (
        <>
          <TableFrame label={`${report.title} tablosu`} caption={report.title}>
            <thead>
              <tr>
                {report.columns.map((c) => (
                  <th key={c[0]} scope="col">
                    {c[1]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 8).map((r, i) => (
                <tr key={i}>
                  {report.columns.map((c) => (
                    <td key={c[0]}>{String(cell(r, c))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </TableFrame>
          <p className="text-xs text-foreground-muted">
            {shown.length} satır
            {shown.length > 8 ? ", ilk 8 tanesi gösteriliyor; tamamı CSV'de" : ""}
            {rows.length >= LIMIT
              ? `. En çok ${LIMIT} satır listelenir, filtre bu satırlarda arar.`
              : "."}
          </p>
        </>
      )}
      {saving && (
        <SaveReportDialog
          title={report.title}
          view={{
            report: report.id,
            department,
            person: person.trim(),
            period: report.range ? period : null,
            from_on: report.range && period === "custom" ? from : null,
            to_on: report.range && period === "custom" ? to : null,
          }}
          onClose={(done) => {
            setSaving(false);
            if (done) onSaved();
          }}
        />
      )}
    </Block>
  );
}
