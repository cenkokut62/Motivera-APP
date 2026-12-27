import { t } from "@motivera/ui/i18n";
import {
  Button,
  cn,
  columnHelper,
  DataTable,
  type DataTableColumn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from "@motivera/ui";
import { BarList } from "@motivera/ui/charts";
import {
  Activity,
  Archive,
  CalendarDays,
  ChartColumn,
  Clock3,
  Download,
  FileText,
  List,
  Search,
  UsersRound,
  Wallet,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { closedByPackage, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  formatDay,
  formatNumber,
  GROUPS,
  type ReportColumn,
  type ReportDef,
  REPORTS,
  shown,
} from "./report-defs";
import { download, type Format } from "./report-export";
import { type Chosen, countBy, filterRows, type ReportRow as Row } from "./report-filter";
import { chosenCount, chosenText, FilterPanel } from "./report-filters";
import { ReportLog } from "./report-log";
import { Person } from "./report-people";
import { PERIOD_LABEL, type Period, periodRange } from "./report-period";
import {
  type People,
  SAVED_COLUMNS,
  type SavedReport,
  SaveReportDialog,
  SavedReports,
} from "./saved-reports";

/** The database stops here; the page says so when a report reaches it. */
const LIMIT = 2000;
const PAGE = 1000;

/** The API answers at most a page at a time. */
async function readAll(report: ReportDef, args: Record<string, string>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < LIMIT; from += PAGE) {
    let query = supabase.rpc(report.rpc, args);
    for (const key of report.order)
      query = query.order(key.replace("!", ""), { ascending: !key.endsWith("!") });
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data as Row[] | null) ?? [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/** Cards of the people the viewer may read, for pictures and links. */
function usePeople(tenantId: string): People {
  const [people, setPeople] = useState<People>({
    byNo: new Map(),
    byName: new Map(),
    byUser: new Map(),
  });
  useEffect(() => {
    let current = true;
    void (async () => {
      const list: {
        id: string;
        user_id: string | null;
        employee_no: string;
        first_name: string;
        last_name: string;
      }[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data } = await supabase
          .from("employees")
          .select("id, user_id, employee_no, first_name, last_name")
          .eq("tenant_id", tenantId)
          .order("id")
          .range(from, from + PAGE - 1);
        list.push(...((data as typeof list | null) ?? []));
        if ((data?.length ?? 0) < PAGE) break;
      }
      if (!current) return;
      const byName = new Map<string, string>();
      // Two people of one name: neither is linked.
      for (const e of list) {
        const name = `${e.first_name} ${e.last_name}`;
        byName.set(name, byName.has(name) ? "" : e.id);
      }
      setPeople({
        byNo: new Map(list.map((e) => [e.employee_no, e.id])),
        byName,
        byUser: new Map(
          list.flatMap((e) =>
            e.user_id ? [[e.user_id, { id: e.id, name: `${e.first_name} ${e.last_name}` }]] : [],
          ),
        ),
      });
    })();
    return () => {
      current = false;
    };
  }, [tenantId]);
  return people;
}

/** The icon of each group, in the order of GROUPS. */
const GROUP_ICONS = [UsersRound, CalendarDays, Wallet, FileText, Archive];

/** Raporlar: ready tables with filters and downloads; each one appears only for people who may read that data. */
export function ReportsPage() {
  const panel = usePanel();
  const mine = REPORTS.filter(
    (r) => panel.permissions.has(r.permission) && !closedByPackage(panel, r.permission),
  );
  const [tab, setTab] = useState("reports");
  const [open, setOpen] = useState<{ id: string; view?: SavedReport; nonce: number }>();
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [find, setFind] = useState("");
  const people = usePeople(panel.tenantId);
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
  const show = useCallback((id: string, view?: SavedReport) => {
    setTab("reports");
    setOpen((o) => ({ id, view, nonce: (o?.nonce ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    const view = asked && saved.find((s) => s.id === asked);
    if (!view) return;
    show(view.report, view);
    setQuery({}, { replace: true });
  }, [asked, saved, setQuery, show]);

  const report = mine.find((r) => r.id === open?.id) ?? mine[0];
  const readable = saved.filter((s) => mine.some((r) => r.id === s.report));
  const q = find.trim().toLocaleLowerCase("tr");

  return (
    <Page
      title={t("Raporlar")}
      description={t("Firmanın verisinden hazır tablolar. Süzün, sıralayın, indirin.")}
    >
      {!report ? (
        <p className="framed px-4 py-6 text-sm text-foreground-muted">
          {t(
            "Görebileceğiniz bir rapor yok. Raporlar, ilgili bilgiyi görme yetkisi olanlara açılır.",
          )}
        </p>
      ) : (
        <>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="reports">
                <ChartColumn className="size-4" /> {t("Raporlar")}
              </TabsTrigger>
              <TabsTrigger value="saved">
                <List className="size-4" /> {t("Kayıtlı ({count})", { count: readable.length })}
              </TabsTrigger>
              <TabsTrigger value="log">
                <Clock3 className="size-4" /> {t("İndirme geçmişi")}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {tab === "saved" && (
            <SavedReports
              items={readable}
              people={people}
              titleOf={(id) => mine.find((r) => r.id === id)?.title ?? ""}
              onOpen={(view) => show(view.report, view)}
              onChanged={load}
            />
          )}
          {tab === "log" && <ReportLog />}
          {tab === "reports" && (
            <div className="grid items-start gap-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
              <Select value={report.id} onValueChange={(id) => show(id)}>
                <SelectTrigger aria-label={t("Rapor")} className="lg:hidden">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mine.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <nav
                aria-label={t("Rapor listesi")}
                className="hidden flex-col gap-1 lg:flex lg:border-r lg:border-border lg:pr-4"
              >
                <label className="relative mb-3">
                  <Search
                    aria-hidden
                    className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
                  />
                  <Input
                    type="search"
                    className="pl-9"
                    aria-label={t("Raporlarda ara")}
                    placeholder={t("Raporlarda ara")}
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                  />
                </label>
                {GROUPS.map((g, index) => {
                  const Icon = GROUP_ICONS[index];
                  const items = mine.filter(
                    (r) => g.ids.includes(r.id) && r.title.toLocaleLowerCase("tr").includes(q),
                  );
                  if (!items.length) return null;
                  return (
                    <details
                      key={`${g.name}${q}${g.ids.includes(report.id)}`}
                      open={Boolean(q) || g.ids.includes(report.id)}
                      className="border-b border-border"
                    >
                      <summary className="flex cursor-pointer items-center gap-3 px-2 py-3 text-sm font-medium">
                        {Icon && <Icon className="size-4 shrink-0" />}
                        <span className="flex-1">{g.name}</span>
                        <span className="text-xs text-foreground-muted">{items.length}</span>
                      </summary>
                      <div className="flex flex-col pb-2">
                        {items.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            aria-current={r.id === report.id}
                            onClick={() => show(r.id)}
                            className={cn(
                              "border-l-2 border-transparent py-1.5 pr-3 pl-7 text-left text-sm hover:bg-surface-muted",
                              r.id === report.id && "border-primary font-medium text-primary",
                            )}
                          >
                            {r.title}
                          </button>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </nav>
              <ReportView
                key={`${report.id}:${open?.nonce ?? 0}`}
                report={report}
                view={open?.id === report.id ? open.view : undefined}
                people={people}
                onSaved={load}
              />
            </div>
          )}
        </>
      )}
    </Page>
  );
}

const helper = columnHelper<Row>();

function ReportView({
  report,
  view,
  people,
  onSaved,
}: {
  report: ReportDef;
  view?: SavedReport;
  people: People;
  onSaved: () => void;
}) {
  const panel = usePanel();
  const [chosen, setChosen] = useState<Chosen>(() => ({
    // Reports saved before the redesign kept the department on its own.
    ...(view?.department && { department: [view.department] }),
    ...view?.view?.filters,
  }));
  const [query, setQuery] = useState(view?.person ?? "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState<Period>(view?.period ?? "this_year");
  const [range, setRange] = useState(() =>
    view?.from_on && view.to_on
      ? { from: view.from_on, to: view.to_on }
      : periodRange(period === "custom" ? "this_year" : period),
  );
  const { from, to } = range;
  const badRange = Boolean(report.range) && !(from && to && from <= to);

  const [loaded, setLoaded] = useState<Row[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoaded(undefined);
    setFailed(false);
    if (badRange) return;
    // Only the newest request may write: the range can change while one is on its way.
    let current = true;
    readAll(report, {
      p_tenant_id: panel.tenantId,
      ...(report.range && { p_from: from, p_to: to }),
    }).then(
      (rows) => current && setLoaded(rows),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [report, panel.tenantId, from, to, badRange]);

  const all = useMemo(
    () =>
      (loaded ?? []).map((row) => {
        const next: Row = { ...row };
        if (report.id === "evrak") next["ack"] = row["acked_at"] ? "yes" : "no";
        // The owner holds no role: the database sends none.
        if (report.id === "kullanici") next["role_name"] ??= t("Firma sahibi");
        for (const c of report.columns) {
          if (c.kind !== "person") continue;
          const id = c.idKey
            ? row[c.idKey]
            : c.subject
              ? people.byNo.get(String(row["employee_no"]))
              : people.byName.get(String(row[c.key]));
          next[`${c.key}:id`] = id || undefined;
        }
        return next;
      }),
    [loaded, people, report],
  );
  // Card ids were put under "<column>:id".
  const columns: ReportColumn[] = useMemo(
    () => report.columns.map((c) => (c.kind === "person" ? { ...c, idKey: `${c.key}:id` } : c)),
    [report],
  );
  const kinds = useMemo(() => Object.fromEntries(columns.map((c) => [c.key, c.kind])), [columns]);
  // Names, codes and choices are searched as they are read on screen.
  const search = useMemo(() => {
    const searched = columns.filter((c) => ["person", "text", "pick"].includes(c.kind));
    return {
      placeholder: t("Tabloda ara"),
      text: (row: Row) => searched.map((c) => shown(c, row)).join(" "),
    };
  }, [columns]);
  // Kept between renders: new data would send the table back to its first page.
  const filtered = useMemo(
    () => filterRows(all, kinds, chosen, "", search.text),
    [all, kinds, chosen, search],
  );
  // The figures, the chart and the files follow the search box too.
  const rows = filterRows(filtered, kinds, {}, query, search.text);

  const tableColumns: DataTableColumn<Row>[] = useMemo(
    () =>
      columns.map((c) =>
        helper.accessor((row) => shown(c, row), {
          id: c.key,
          header: c.label,
          sortFn: (a, b) => {
            const [x, y] = [a.original[c.key], b.original[c.key]];
            if (c.kind === "number") return Number(x ?? -Infinity) - Number(y ?? -Infinity);
            if (c.kind === "date" || c.kind === "month")
              return String(x ?? "").localeCompare(String(y ?? ""));
            return shown(c, a.original).localeCompare(shown(c, b.original), "tr", {
              numeric: true,
            });
          },
          // An explicit "cell: undefined" would blank the column: the key is left out instead.
          ...(c.kind === "person" && {
            cell: (x) =>
              x.getValue() ? (
                <Person
                  name={String(x.getValue())}
                  id={x.row.original[c.idKey!] as string | undefined}
                />
              ) : null,
          }),
        }),
      ),
    [columns],
  );
  const onFilters = useCallback((f: { query: string }) => setQuery(f.query), []);
  // What the table shows right now: the files and the saved view take it from here.
  const table = useRef({ rows: [] as Row[], columns: [] as string[], sort: [] as Sort });

  const periodText = report.range
    ? period === "custom"
      ? `${formatDay(from)} – ${formatDay(to)}`
      : PERIOD_LABEL[period]
    : "";
  const limit =
    all.length >= LIMIT
      ? t("En çok {LIMIT} satır listelenir, filtre bu satırlarda arar.", { LIMIT })
      : "";

  async function save(format: Format) {
    setBusy(true);
    try {
      const out = table.current;
      // Only the period and the chosen departments go into the log: never a name or the searched text.
      const scope = [periodText, ...(chosen["department"] ?? [])].filter(Boolean).join(" · ");
      const { error } = await supabase.rpc("log_report_export", {
        p_tenant_id: panel.tenantId,
        p_report: report.id,
        p_format: format,
        p_rows: out.rows.length,
        p_scope: scope,
      });
      if (error) return void toast.error(t("İndirme kaydedilemedi, dosya oluşturulmadı."));
      await download(
        format,
        {
          title: report.title,
          file: report.file,
          summary: [periodText, chosenText(columns, chosen), limit].filter(Boolean).join(" · "),
          columns: out.columns.flatMap((id) => columns.find((c) => c.key === id) ?? []),
          rows: out.rows,
        },
        panel,
      );
    } catch {
      toast.error(t("Dosya oluşturulamadı"));
    } finally {
      setBusy(false);
    }
  }

  const active = chosenCount(chosen);
  return (
    <section className="flex min-w-0 flex-col gap-6" aria-labelledby="rapor-basligi">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-64 flex-1">
          <h2 id="rapor-basligi" className="font-heading text-xl font-semibold">
            {report.title}
            {view && <span className="font-normal text-foreground-muted"> · {view.name}</span>}
          </h2>
          <p className="text-sm text-foreground-muted">{report.about}</p>
        </div>
        <Button variant="ghost" disabled={badRange} onClick={() => setSaving(true)}>
          <Activity className="size-4" /> {t("Kaydet")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={busy || !rows.length}>
              <Download className="size-4" /> {t("İndir")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void save("xlsx")}>
              {t("Excel (.xlsx)")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void save("pdf")}>
              {t("PDF, firma antetiyle")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void save("csv")}>CSV</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {/* The figures and the chart sit under each other: a long chart never stretches the figures. */}
      {loaded && (
        <div className="flex flex-col gap-5 border-y border-border py-5">
          <dl className="flex flex-wrap gap-x-12 gap-y-4">
            {report.figures.map(([label, value]) => (
              <div key={label} className="min-w-24">
                <dt className="text-xs text-foreground-muted">{label}</dt>
                <dd className="font-heading text-2xl font-semibold tabular-nums">
                  {formatNumber(value(rows))}
                </dd>
              </div>
            ))}
          </dl>
          <figure className="min-w-0 border-t border-border pt-4">
            <figcaption className="text-sm font-medium">{report.chart.title}</figcaption>
            <div className="-mx-4 sm:-mx-5">
              <BarList
                rows={countBy(
                  // The documents chart counts who has not confirmed.
                  report.id === "evrak" ? rows.filter((r) => r["ack"] === "no") : rows,
                  report.chart.key,
                  report.chart.sum,
                )
                  .slice(0, 6)
                  .map((b) => ({
                    name:
                      columns.find((c) => c.key === report.chart.key)?.options?.[b.value] ??
                      b.value,
                    count: b.count,
                  }))}
                empty={t("Veri yok")}
                className="grid gap-x-10 sm:grid-cols-2 xl:grid-cols-3"
              />
            </div>
          </figure>
        </div>
      )}

      {active > 0 && !filtersOpen && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-foreground-muted">
          {chosenText(columns, chosen)}
          <Button size="sm" variant="ghost" onClick={() => setChosen({})}>
            {t("Filtreleri temizle")}
          </Button>
        </p>
      )}

      {badRange && (
        <p className="text-sm text-foreground-muted">
          {t("Başlangıç ve bitiş tarihini seçin; bitiş, başlangıçtan önce olamaz.")}
        </p>
      )}
      {failed ? (
        <p className="text-sm text-foreground-muted">
          {t("Rapor yüklenemedi. Sayfayı yenileyin.")}
        </p>
      ) : (
        <DataTable
          flush
          caption={report.title}
          data={filtered}
          loading={!loaded && !badRange}
          columns={tableColumns}
          getRowId={(row) => String(all.indexOf(row))}
          pageSize={20}
          hiddenColumns={
            view?.view?.columns
              ? columns.map((c) => c.key).filter((k) => !view.view.columns!.includes(k))
              : columns.filter((c) => c.hidden).map((c) => c.key)
          }
          initialSort={view?.view?.sort?.[0]}
          initialFilters={{ query: view?.person ?? "", columns: [] }}
          onFiltersChange={onFilters}
          search={search}
          empty={{
            title: active
              ? t("Bu filtreye uyan satır yok")
              : report.range
                ? t("Bu tarihlerde kayıt yok.")
                : t("Bu raporda henüz satır yok."),
          }}
          toolbar={(sorted, state) => {
            table.current = { rows: sorted, columns: state.columns, sort: state.sorting };
            return (
              <>
                {report.range && (
                  <Select
                    value={period}
                    onValueChange={(v) => {
                      setPeriod(v as Period);
                      if (v !== "custom") setRange(periodRange(v as Exclude<Period, "custom">));
                    }}
                  >
                    <SelectTrigger aria-label={t("Dönem")} className="w-36">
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
                <Button
                  variant="secondary"
                  size="sm"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((o) => !o)}
                >
                  <List /> {active ? t("Filtrele ({count})", { count: active }) : t("Filtrele")}
                </Button>
              </>
            );
          }}
          below={
            <>
              {report.range && period === "custom" && (
                <div className="mb-4 flex flex-wrap gap-3">
                  {(["from", "to"] as const).map((key) => (
                    <label key={key} className="flex items-center gap-2 text-sm">
                      {key === "from" ? t("Başlangıç") : t("Bitiş")}
                      <Input
                        type="date"
                        className="w-40"
                        value={range[key]}
                        onChange={(e) => setRange({ ...range, [key]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              )}
              {filtersOpen && (
                <FilterPanel columns={columns} rows={all} chosen={chosen} onChange={setChosen} />
              )}
              {limit && <p className="pb-3 text-xs text-foreground-muted">{limit}</p>}
            </>
          }
        />
      )}
      {saving && (
        <SaveReportDialog
          title={report.title}
          view={{
            report: report.id,
            department: "",
            person: query.trim().slice(0, 100),
            period: report.range ? period : null,
            from_on: report.range && period === "custom" ? from : null,
            to_on: report.range && period === "custom" ? to : null,
            view: { filters: chosen, columns: table.current.columns, sort: table.current.sort },
          }}
          summary={[periodText, chosenText(columns, chosen)].filter(Boolean).join(" · ")}
          onClose={(done) => {
            setSaving(false);
            if (done) onSaved();
          }}
        />
      )}
    </section>
  );
}

type Sort = { id: string; desc: boolean }[];
