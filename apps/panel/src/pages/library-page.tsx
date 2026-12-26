import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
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
  cn,
  toast,
} from "@motivera/ui";
import { ReadRings } from "@motivera/ui/charts";
import { downloadCsv } from "@motivera/ui/csv";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BellRing,
  ChartColumn,
  Check,
  Download,
  Eye,
  FileClock,
  FileText,
  List,
  PencilLine,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  UsersRound,
} from "@motivera/ui/icons";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Narrowed } from "./narrowed";
import { usePanel } from "../lib/panel";
import { useAskedRecord } from "../lib/asked-record";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import { type Audience, audienceText } from "./audience";
import {
  type DocSettings,
  SettingsFields,
  settingsParams,
  settingsProblem,
} from "./document-settings";
import { daysLeft } from "./documents";
import { own } from "./payroll-section";
import { PdfPane } from "./pdf-pane";

interface Mine {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  requires_ack: boolean;
  valid_until: string | null;
  version: number;
  file_path: string;
  file_name: string;
  updated_at: string;
  acked_at: string | null;
  note: string | null;
}
export interface Doc extends Omit<Mine, "acked_at" | "note"> {
  status: "active" | "archived";
  acked: number;
  people: number;
  audience: Audience;
  target_ids: string[];
  /** Set when it was written in the panel's editor. */
  source_path: string | null;
}
interface Version {
  version: number;
  file_path: string;
  file_name: string;
  note: string | null;
  created_at: string;
}

interface Reader {
  employee_id: string;
  full_name: string;
  acked_at: string | null;
  department: string | null;
}
interface Stats {
  added: number;
  acked: number;
  expected: number;
  acked_before: number;
  expected_before: number;
}
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const day = (value: string) => dateFmt.format(new Date(value));
const until = (value: string) => dateFmt.format(new Date(`${value}T00:00:00`));
const LIST_PAGE = 10;
const PEOPLE_PAGE = 12;

async function download(path: string) {
  const { data, error } = await supabase.storage.from("library").download(path);
  if (error || !data) throw error ?? new Error("empty"); // i18n-stored
  return data;
}

const matches = (d: { title: string; category: string | null }, query: string) =>
  `${d.title} ${d.category ?? ""}`
    .toLocaleLowerCase("tr")
    .includes(query.trim().toLocaleLowerCase("tr"));
const due = (d: { valid_until: string | null }) => (daysLeft(d.valid_until) ?? 31) <= 30;
const unconfirmed = (d: Doc) => d.status === "active" && d.requires_ack && d.acked < d.people;

function Validity({ value }: { value: string | null }) {
  const left = daysLeft(value);
  if (left === null || left > 30) return null;
  return (
    <Badge tone={left < 0 ? "danger" : "warning"} dot>
      {left < 0 ? t("Süresi doldu") : t("{count} gün kaldı", { count: left })}
    </Badge>
  );
}

function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  if (pages < 2) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-foreground-muted tabular-nums">
      <span>
        {page + 1} / {pages}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("Önceki sayfa")}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        <ArrowLeft aria-hidden />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("Sonraki sayfa")}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        <ArrowRight aria-hidden />
      </Button>
    </div>
  );
}

/** Search and filter on one line, then the matching documents a page at a time. */
function DocList<D extends Mine | Doc>({
  docs,
  picked,
  onPick,
  query,
  onQuery,
  filter,
  filters,
  onFilter,
  children,
}: {
  docs: D[];
  picked: string | undefined;
  onPick: (id: string) => void;
  query: string;
  onQuery: (query: string) => void;
  filter: string;
  /** No select when the page is already narrowed. */
  filters: [string, string][] | undefined;
  onFilter: (filter: string) => void;
  children: (doc: D) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(docs.length / LIST_PAGE);
  // The chosen document's page, until the reader turns the pages.
  const at = docs.findIndex((d) => d.id === picked);
  const shown = Math.min(page, Math.max(0, pages - 1));
  useEffect(() => {
    if (at >= 0) setPage(Math.floor(at / LIST_PAGE));
  }, [at]);
  return (
    <div className="flex min-w-0 flex-col gap-3 lg:border-r lg:border-border lg:pr-4">
      <div className={cn("grid gap-2", filters && "grid-cols-2")}>
        <div className="relative min-w-0">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
          />
          <Input
            type="search"
            className="pl-9"
            aria-label={t("Evrak ara")}
            placeholder={t("Ara")}
            value={query}
            onChange={(e) => {
              setPage(0);
              onQuery(e.target.value);
            }}
          />
        </div>
        {filters && (
          <Select
            value={filter}
            onValueChange={(v) => {
              setPage(0);
              onFilter(v);
            }}
          >
            <SelectTrigger aria-label={t("Süz")} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filters.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {docs.length === 0 && (
        <p className="py-6 text-center text-sm text-foreground-muted">{t("Eşleşen evrak yok")}</p>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {docs.slice(shown * LIST_PAGE, (shown + 1) * LIST_PAGE).map((d) => (
          <li key={d.id} data-record={d.id}>
            <button
              type="button"
              aria-current={d.id === picked}
              onClick={() => onPick(d.id)}
              className={cn(
                "flex w-full gap-3 border-l-2 py-3.5 pr-1 pl-3 text-left",
                d.id === picked ? "border-primary" : "border-transparent",
              )}
            >
              <FileText
                aria-hidden
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  d.id === picked ? "text-primary" : "text-foreground-muted",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="text-sm font-medium break-words">{d.title}</span>
                <span className="text-xs text-foreground-muted">
                  {d.category ? `${d.category}, ` : ""}
                  {t("sürüm {version}", { version: d.version })}, {day(d.updated_at)}
                </span>
                {children(d)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Pager page={shown} pages={pages} onPage={setPage} />
    </div>
  );
}

/** Evrak: the firm's library. The audience reads and confirms; people with documents.manage upload, version and see the report. */
export function LibraryPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("documents.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [docs, setDocs] = useState<Doc[]>();
  const [stats, setStats] = useState<Stats>();
  const [tab, setTab] = useState<"mine" | "manage">();
  const [pickedMine, setPickedMine] = useState<string>();
  const [pickedDoc, setPickedDoc] = useState<string>();
  // From the start page: ?goster=suresi, the active documents that run out within 30 days or already have.
  // ?goster=onaysiz: active documents somebody has still not acknowledged.
  const [params, setParams] = useSearchParams();
  const view = manage ? params.get("goster") : null;

  const load = useCallback(() => {
    supabase.rpc("my_documents", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setMine((data as Mine[] | null) ?? []);
    });
    if (!manage) return;
    supabase
      .rpc("list_documents", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setDocs((data as Doc[] | null) ?? []));
    supabase
      .rpc("document_stats", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setStats((data as Stats[] | null)?.[0]));
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);
  // Read by the person: their own copy. Only managed: the management tab.
  useAskedRecord(
    mine &&
      ((id) => {
        if (mine.some((m) => m.id === id)) {
          setTab("mine");
          setPickedMine(id);
          return true;
        }
        if (!docs?.some((d) => d.id === id)) return false;
        setTab("manage");
        setPickedDoc(id);
        return true;
      }),
  );

  const waiting = (mine ?? []).filter((m) => m.requires_ack && !m.acked_at).length;
  // Something to confirm opens the reader; otherwise a manager starts at the list.
  const shown = !manage ? "mine" : view ? "manage" : (tab ?? (waiting ? "mine" : "manage"));

  return (
    <Page
      title={t("Evrak")}
      description={t(
        "Firmanın yönetmelik, el kitabı ve formları. Onay istenen evrakı okuyup onaylayın.",
      )}
      actions={
        manage && (
          <Button asChild>
            <Link to={`/${panel.slug}/evrak/yeni`}>
              <Plus />
              {t("Yeni evrak")}
            </Link>
          </Button>
        )
      }
    >
      {manage && !view && mine && (
        <Tabs className="self-start" value={shown} onValueChange={(v) => setTab(v as "mine")}>
          <TabsList>
            <TabsTrigger value="mine" icon={<Send aria-hidden />}>
              {t("Bana gelen ({count})", { count: waiting })}
            </TabsTrigger>
            <TabsTrigger value="manage" icon={<List aria-hidden />}>
              {t("Evrak yönetimi")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {mine === undefined || (shown === "manage" && !docs) ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : shown === "mine" ? (
        mine.length === 0 ? (
          <EmptyState title={t("Size gönderilen evrak yok.")} />
        ) : (
          <Inbox mine={mine} picked={pickedMine} onPick={setPickedMine} reload={load} />
        )
      ) : docs!.length === 0 ? (
        <EmptyState title={t("Henüz evrak eklenmedi")} />
      ) : (
        <Manage
          docs={docs!}
          stats={stats}
          view={view}
          picked={pickedDoc}
          onPick={setPickedDoc}
          reload={load}
          clearView={() => setParams({}, { replace: true })}
        />
      )}
    </Page>
  );
}

function Inbox({
  mine,
  picked,
  onPick,
  reload,
}: {
  mine: Mine[];
  picked: string | undefined;
  onPick: (id: string) => void;
  reload: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const rows = mine.filter(
    (m) =>
      matches(m, query) &&
      (filter === "all" || (m.requires_ack && (filter === "waiting" ? !m.acked_at : !!m.acked_at))),
  );
  const doc = rows.find((m) => m.id === picked) ?? rows[0];

  async function confirm(m: Mine) {
    setBusy(true);
    const { error } = await supabase.rpc("ack_document", {
      p_document_id: m.id,
      p_version: m.version,
    });
    setBusy(false);
    if (error?.code === "55000") {
      reload();
      return toast.error(t("Bu evrakın yeni sürümü yayınlandı"), {
        description: t("Yeni sürümü açıp okuduktan sonra onaylayın."),
      });
    }
    if (error) return toast.error(t("Onay kaydedilemedi"));
    // The confirmed document stays on screen although the waiting ones sort first.
    onPick(m.id);
    toast.success(t("Okuduğunuz kaydedildi"));
    waitingChanged();
    reload();
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <DocList
        docs={rows}
        picked={doc?.id}
        onPick={onPick}
        query={query}
        onQuery={setQuery}
        filter={filter}
        onFilter={setFilter}
        filters={[
          ["all", t("Tümü")],
          ["waiting", t("Onay bekleyen")],
          ["done", t("Onayladıklarım")],
        ]}
      >
        {(m) => (
          <span className="flex flex-wrap gap-2">
            {m.requires_ack &&
              (m.acked_at ? (
                <Badge tone="success" dot>
                  {t("Onayladınız")}
                </Badge>
              ) : (
                <Badge tone="warning" dot>
                  {t("Onayınızı bekliyor")}
                </Badge>
              ))}
            <Validity value={m.valid_until} />
          </span>
        )}
      </DocList>
      {doc && (
        <section aria-label={doc.title} className="flex min-w-0 flex-col gap-4">
          <div className="min-w-0">
            <h2 className="font-heading text-xl font-semibold break-words">{doc.title}</h2>
            <p className="text-sm text-foreground-muted">
              {t("Sürüm {version}", { version: doc.version })}, {day(doc.updated_at)},{" "}
              {doc.valid_until
                ? t("{date} tarihine kadar geçerli", { date: until(doc.valid_until) })
                : t("Süresiz")}
            </p>
            {doc.description && <p className="mt-1 text-sm">{doc.description}</p>}
          </div>
          {doc.note && doc.version > 1 && (
            <p className="flex items-start gap-2 text-sm">
              <FileClock aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              {t("Bu sürümde değişen: {note}", { note: doc.note })}
            </p>
          )}
          <PdfPane id={doc.file_path} name={doc.file_name} load={() => download(doc.file_path)} />
          {doc.requires_ack && (
            <div className="bg-surface sm:sticky sm:bottom-0 sm:pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background py-3 pr-3 pl-5 shadow-lg">
                <span className="text-sm text-foreground-muted">
                  {doc.acked_at
                    ? t("Bu sürümü onayladınız.")
                    : t("Okuduktan sonra onaylayın. Onayınız sürümle birlikte kaydedilir.")}
                </span>
                {!doc.acked_at && (
                  <Button disabled={busy} onClick={() => void confirm(doc)}>
                    <Check aria-hidden />
                    {t("Okudum, onayladım")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Trend({ delta, unit = "" }: { delta: number; unit?: string }) {
  if (delta === 0) return null;
  const up = delta > 0;
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-sm font-medium tabular-nums",
        up ? "text-success" : "text-danger",
      )}
    >
      <svg aria-hidden viewBox="0 0 44 24" className="h-6 w-11" fill="none" stroke="currentColor">
        <path
          d={up ? "M2 20 12 12l8 4L40 4M31 3h10v9" : "M2 4l10 8 8-4 20 12M31 21h10v-9"}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {up ? `+${delta}` : delta}
      {unit && ` ${unit}`}
    </span>
  );
}

function Figures({ docs, stats }: { docs: Doc[]; stats: Stats | undefined }) {
  const active = docs.filter((d) => d.status === "active");
  const rate = (a: number, b: number) => (b ? Math.round((100 * a) / b) : undefined);
  const now = stats && rate(stats.acked, stats.expected);
  const before = stats && rate(stats.acked_before, stats.expected_before);
  const figures = [
    {
      label: t("Yayında evrak"),
      value: String(active.length),
      note: stats?.added ? t("{count} tanesi bu ay eklendi", { count: stats.added }) : "",
    },
    {
      label: t("Onay oranı"),
      value: now === undefined ? "-" : `%${now}`,
      note: before === undefined ? "" : t("30 gün öncesine göre"),
      delta: now !== undefined && before !== undefined ? now - before : undefined,
      unit: t("puan"),
    },
    {
      label: t("Bekleyen onay"),
      value: stats ? String(stats.expected - stats.acked) : "-",
      note: before === undefined ? "" : t("30 gün öncesine göre"),
      delta:
        stats && before !== undefined
          ? stats.expected - stats.acked - (stats.expected_before - stats.acked_before)
          : undefined,
    },
    {
      label: t("Süresi yaklaşan"),
      value: String(active.filter(due).length),
      note: t("30 gün içinde"),
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-y-5 border-y border-border py-5 lg:grid-cols-4 lg:divide-x lg:divide-border">
      {figures.map((f) => (
        <div key={f.label} className="flex min-w-0 flex-col gap-1 lg:px-6 lg:first:pl-0">
          <dt className="text-xs text-foreground-muted">{f.label}</dt>
          <dd className="flex flex-wrap items-center gap-x-3 font-heading text-2xl font-semibold tabular-nums">
            {f.value}
            {f.delta !== undefined && <Trend delta={f.delta} unit={f.unit} />}
          </dd>
          <dd className="text-xs text-foreground-muted">{f.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Manage({
  docs,
  stats,
  view,
  picked,
  onPick,
  reload,
  clearView,
}: {
  docs: Doc[];
  stats: Stats | undefined;
  view: string | null;
  picked: string | undefined;
  onPick: (id: string) => void;
  reload: () => void;
  clearView: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const active = docs.filter((d) => d.status === "active");
  const narrowed =
    view === "suresi"
      ? active.filter(due)
      : view === "onaysiz"
        ? active.filter(unconfirmed)
        : undefined;
  const rows = (
    narrowed ??
    (filter === "archived"
      ? docs.filter((d) => d.status === "archived")
      : filter === "waiting"
        ? active.filter(unconfirmed)
        : filter === "expiring"
          ? active.filter(due)
          : active)
  ).filter((d) => matches(d, query));
  // A record asked for by search shows even when the filter would leave it out.
  const doc = docs.find((d) => d.id === picked && (rows.includes(d) || !narrowed)) ?? rows[0];

  return (
    <>
      {narrowed && <Narrowed count={narrowed.length} />}
      <Figures docs={docs} stats={stats} />
      <div className="grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <DocList
          docs={rows}
          picked={doc?.id}
          onPick={onPick}
          query={query}
          onQuery={setQuery}
          filter={filter}
          onFilter={(v) => {
            setFilter(v);
            onPick("");
          }}
          filters={
            narrowed
              ? undefined
              : [
                  ["all", t("Tümü")],
                  ["waiting", t("Onay bekleyen")],
                  ["expiring", t("Süresi yaklaşan")],
                  ["archived", t("Arşivde")],
                ]
          }
        >
          {(d) => (
            <>
              {d.requires_ack ? (
                <span className="flex w-full items-center gap-2 text-xs text-foreground-muted tabular-nums">
                  <span aria-hidden className="h-1.5 flex-1 rounded-full bg-surface-muted">
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${(100 * d.acked) / Math.max(d.people, 1)}%` }}
                    />
                  </span>
                  {d.acked} / {d.people}
                </span>
              ) : (
                <span className="text-xs text-foreground-muted">{t("Onay istenmiyor")}</span>
              )}
              {d.status === "active" ? (
                <Validity value={d.valid_until} />
              ) : (
                <Badge>{t("Arşivde")}</Badge>
              )}
            </>
          )}
        </DocList>
        {doc && (
          <Detail
            key={`${doc.id}:${doc.version}`}
            doc={doc}
            reload={() => {
              if (narrowed && doc.status !== "active") clearView();
              reload();
            }}
          />
        )}
      </div>
    </>
  );
}

function Section({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-4 border-t border-border pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-heading text-base font-semibold">
          <span aria-hidden className="text-primary">
            {icon}
          </span>
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Detail({ doc, reload }: { doc: Doc; reload: () => void }) {
  const panel = usePanel();
  const navigate = useNavigate();
  const still = useReducedMotion();
  const [readers, setReaders] = useState<Reader[]>();
  const [versions, setVersions] = useState<Version[]>();
  const [page, setPage] = useState(0);
  const [reading, setReading] = useState<{ path: string; name: string; version: number }>();
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [reminded, setReminded] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = doc.status === "active";

  useEffect(() => {
    supabase
      .rpc("document_versions_of", { p_document_id: doc.id })
      .then(({ data }) => setVersions((data as Version[] | null) ?? []));
    // The counts change when the audience does, so the names are read again with them.
    if (doc.requires_ack)
      supabase
        .rpc("document_report", { p_document_id: doc.id })
        .then(({ data }) => setReaders((data as Reader[] | null) ?? []));
  }, [doc.id, doc.requires_ack, doc.acked, doc.people]);

  const pending = (readers ?? []).filter((r) => !r.acked_at);
  const pages = Math.ceil(pending.length / PEOPLE_PAGE);
  const at = Math.min(page, Math.max(0, pages - 1));
  const departments = [...new Set((readers ?? []).map((r) => r.department))]
    .map((name) => {
      const of = readers!.filter((r) => r.department === name);
      return {
        name: name ?? t("Bölümsüz"),
        acked: of.filter((r) => r.acked_at).length,
        people: of.length,
      };
    })
    .sort((a, b) => b.people - a.people);

  async function remind() {
    setBusy(true);
    const { data, error } = await supabase.rpc("remind_document", { p_document_id: doc.id });
    setBusy(false);
    if (error)
      return toast.error(
        error.code === "22023" ? error.message : t("Hatırlatma gönderilemedi. Tekrar deneyin."),
      );
    setReminded(true);
    toast.success(t("{count} kişiye hatırlatma gönderildi", { count: data as number }));
  }

  return (
    <section aria-label={doc.title} className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-xl font-semibold break-words">{doc.title}</h2>
          <p className="text-sm text-foreground-muted">
            {doc.category ? `${doc.category}, ` : ""}
            {t("sürüm {version}", { version: doc.version })},{" "}
            {audienceText(doc.audience, doc.target_ids.length)}
            {doc.valid_until
              ? `, ${t("{date} tarihine kadar geçerli", { date: until(doc.valid_until) })}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            onClick={() =>
              setReading({ path: doc.file_path, name: doc.file_name, version: doc.version })
            }
          >
            <Eye aria-hidden />
            {t("Aç")}
          </Button>
          {live && (
            <>
              <Button variant="ghost" onClick={() => setEditing(true)}>
                <SlidersHorizontal aria-hidden />
                {t("Ayarlar")}
              </Button>
              <Button variant="ghost" onClick={() => setArchiving(true)}>
                <Archive aria-hidden />
                {t("Arşivle")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void navigate(`/${panel.slug}/evrak/${doc.id}/surum`)}
              >
                <PencilLine aria-hidden />
                {doc.source_path ? t("Metni düzenle") : t("Yeni sürüm hazırla")}
              </Button>
            </>
          )}
        </div>
      </div>

      {doc.requires_ack && readers && (
        <Section
          icon={<ChartColumn className="size-4" />}
          title={t("Onay durumu")}
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `${doc.title.replace(/[\\/:*?"<>|]+/g, " ")}.csv`,
                  [t("Çalışan"), t("Bölüm"), t("Onay tarihi")],
                  readers.map((r) => [
                    r.full_name,
                    r.department ?? "",
                    r.acked_at ? day(r.acked_at) : t("Bekliyor"),
                  ]),
                )
              }
            >
              <Download aria-hidden />
              CSV
            </Button>
          }
        >
          <div className="grid items-center gap-8 xl:grid-cols-[auto_minmax(0,1fr)]">
            <ReadRings
              read={readers.length - pending.length}
              total={readers.length}
              label={t("onayladı")}
            />
            <ul className="flex flex-col gap-3">
              {departments.map((d) => (
                <li
                  key={d.name}
                  className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_4rem] items-center gap-3 text-sm"
                >
                  <span className="truncate">{d.name}</span>
                  <span aria-hidden className="h-6 rounded-md bg-surface-muted">
                    <motion.span
                      className={cn(
                        "block h-full rounded-md",
                        d.acked === d.people ? "bg-success" : "bg-primary",
                      )}
                      initial={still ? false : { width: 0 }}
                      animate={{ width: `${(100 * d.acked) / d.people}%` }}
                      transition={{ duration: 0.6 }}
                    />
                  </span>
                  <span className="text-right font-semibold tabular-nums">
                    {d.acked} / {d.people}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      )}

      {doc.requires_ack && pending.length > 0 && (
        <Section
          icon={<UsersRound className="size-4" />}
          title={t("Onaylamayanlar ({count})", { count: pending.length })}
          action={
            live && (
              <Button size="sm" disabled={busy || reminded} onClick={() => void remind()}>
                <BellRing aria-hidden />
                {reminded ? t("Hatırlatıldı") : t("Hatırlat")}
              </Button>
            )
          }
        >
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {pending.slice(at * PEOPLE_PAGE, (at + 1) * PEOPLE_PAGE).map((p) => (
              <li key={p.employee_id} className="flex min-w-0 items-center gap-3 text-sm">
                <Avatar name={p.full_name} id={p.employee_id} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{p.full_name}</span>
                  <span className="truncate text-xs text-foreground-muted">{p.department}</span>
                </span>
              </li>
            ))}
          </ul>
          <Pager page={at} pages={pages} onPage={setPage} />
          {live && (
            <p className="text-xs text-foreground-muted">
              {t(
                "Kendiliğinden hatırlatma: yayından 3 gün sonra, sonra haftada bir, en çok 3 kez.",
              )}
            </p>
          )}
        </Section>
      )}

      <Section icon={<FileClock className="size-4" />} title={t("Sürüm geçmişi")}>
        <ol className="flex flex-col">
          {(versions ?? []).map((v, i) => (
            <li key={v.version} className="relative flex gap-4 pb-5 last:pb-0">
              {i < versions!.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-4 bottom-0 left-[0.3125rem] w-px bg-border"
                />
              )}
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-3 shrink-0 rounded-full",
                  v.version === doc.version ? "bg-primary" : "bg-border-strong",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col text-sm">
                <span className="font-medium">
                  {t("Sürüm {version}", { version: v.version })}, {day(v.created_at)}
                </span>
                <span className="truncate text-foreground-muted">{v.note || v.file_name}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("Sürüm {version}: aç", { version: v.version })}
                onClick={() =>
                  setReading({ path: v.file_path, name: v.file_name, version: v.version })
                }
              >
                {t("Aç")}
              </Button>
            </li>
          ))}
        </ol>
      </Section>

      <Dialog open={!!reading} onOpenChange={(o) => !o && setReading(undefined)}>
        <DialogContent
          icon={FileText}
          title={doc.title}
          description={t("Sürüm {version}", { version: reading?.version ?? doc.version })}
          className="sm:max-w-5xl"
        >
          {reading && (
            <PdfPane id={reading.path} name={reading.name} load={() => download(reading.path)} />
          )}
        </DialogContent>
      </Dialog>
      {editing && (
        <SettingsDialog
          doc={doc}
          onClose={(saved) => {
            setEditing(false);
            if (saved) reload();
          }}
        />
      )}
      <ConfirmDialog
        icon={<Archive />}
        open={archiving}
        onOpenChange={setArchiving}
        title={t("Evrak arşive alınsın mı?")}
        description={t("{title} kütüphaneden kalkar.", { title: doc.title })}
        points={[
          t("Kimse onay vermek zorunda kalmaz."),
          t("Dosyalar ve onay kayıtları silinmez, yönetim listesinde görünür."),
          t("Arşivden geri alınamaz; gerekirse yeni evrak olarak ekleyin."),
        ]}
        confirmLabel={t("Arşive al")}
        tone="danger"
        onConfirm={async () => {
          setArchiving(false);
          const { error } = await supabase.rpc("archive_document", { p_document_id: doc.id });
          if (error) return toast.error(error.message);
          toast.success(t("Evrak arşive alındı"));
          reload();
        }}
      />
    </section>
  );
}

function SettingsDialog({ doc, onClose }: { doc: Doc; onClose: (saved: boolean) => void }) {
  const [value, setValue] = useState<DocSettings>({
    title: doc.title,
    category: doc.category ?? "",
    description: doc.description ?? "",
    ack: doc.requires_ack,
    until: doc.valid_until ?? "",
    audience: doc.audience,
    targets: doc.target_ids,
  });
  const [busy, setBusy] = useState(false);

  async function save() {
    const problem = settingsProblem(value);
    if (problem) return toast.error(problem);
    setBusy(true);
    const { error } = await supabase.rpc("update_document", {
      p_document_id: doc.id,
      ...settingsParams(value),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Evrak güncellendi"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={FileText}
        title={t("Evrak ayarları")}
        description={t("Metin değişmez; yeni metin için yeni sürüm hazırlayın.")}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {t("Kaydet")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={own(save)}>
          <SettingsFields value={value} onChange={setValue} withTitle />
        </form>
      </DialogContent>
    </Dialog>
  );
}
