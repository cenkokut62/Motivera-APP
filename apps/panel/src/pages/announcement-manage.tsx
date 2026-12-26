import {
  Alert,
  Avatar,
  Badge,
  Button,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Bell,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Pencil,
  Pin,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AnnouncementIcon } from "./announcement-icon";
import { Attachments, type Details } from "./announcement-links";
import { Bar, Row, Section, Split } from "./announcement-parts";
import { PollBox } from "./announcement-poll";
import { readerState, reportCsv, reportPdf } from "./announcement-report-export";
import {
  KIND_LABEL,
  type ReportRow,
  STATUS_LABEL,
  asKind,
  departmentStats,
  durationLabel,
  percent,
  readTimeline,
} from "./announcements";
import { AUDIENCES, type Audience, matches } from "./audience";
import { RichText } from "./rich-editor";

const ReadRings = lazy(async () => ({ default: (await import("@motivera/ui/charts")).ReadRings }));
const ReadTimeline = lazy(async () => ({
  default: (await import("@motivera/ui/charts")).ReadTimeline,
}));

export interface Managed {
  id: string;
  title: string;
  status: string;
  audience: Audience;
  kind: string;
  require_ack: boolean;
  created_at: string;
  published_at: string | null;
  recipients: number;
  read: number;
  acked: number;
  publish_at: string | null;
  last_reminded_at: string | null;
  auto_remind: boolean;
  pinned: boolean;
}

export interface ManageActions {
  edit: (id: string) => void;
  copy: (id: string) => void;
  publish: (a: Managed) => void;
  schedule: (a: Managed) => void;
  unschedule: (id: string) => void;
  remove: (a: Managed) => void;
  remind: (id: string) => void;
  pin: (id: string, pinned: boolean) => void;
}

const short = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
const long = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });
const PAGE = 8;

function Figures({ all }: { all: Managed[] }) {
  const live = all.filter((a) => a.status === "published");
  const reached = live.filter((a) => a.recipients > 0);
  const next = all
    .filter((a) => a.status === "scheduled" && a.publish_at)
    .map((a) => a.publish_at!)
    .sort()[0];
  const waiting = live.filter((a) => a.require_ack).reduce((n, a) => n + a.recipients - a.acked, 0);
  return (
    <dl className="grid grid-cols-2 gap-y-4 border-y border-border py-4 lg:grid-cols-4 lg:divide-x lg:divide-border">
      {[
        [t("Yayında"), String(live.length)],
        [
          t("Ortalama okunma"),
          reached.length
            ? `%${Math.round(reached.reduce((n, a) => n + percent(a.read, a.recipients), 0) / reached.length)}`
            : "-",
        ],
        [t("Onayı beklenen"), t("{count} onay", { count: waiting })],
        [t("Sıradaki yayın"), next ? short.format(new Date(next)) : "-"],
      ].map(([label, value]) => (
        <div key={label} className="lg:px-5 lg:first:pl-0">
          <dt className="text-xs text-foreground-muted">{label}</dt>
          <dd className="font-heading text-2xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "Yayın yönetimi": every announcement of the firm and, for the picked one, who read it. */
export function Manage({
  all,
  picked,
  onPick,
  actions,
  version,
}: {
  all: Managed[];
  picked: string | undefined;
  onPick: (id: string) => void;
  actions: ManageActions;
  /** Grows when a list is reloaded; the open report loads again. */
  version: number;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("all");
  const shown = all.filter((a) => status === "all" || a.status === status);
  const item = all.find((a) => a.id === picked) ?? shown[0];

  return (
    <div className="flex flex-col gap-6">
      <Figures all={all} />
      <Split
        open={open}
        onBack={() => setOpen(false)}
        list={
          <div className="flex flex-col gap-3">
            <Tabs value={status} onValueChange={setStatus}>
              <TabsList className="[&>button]:flex-1 [&>button]:justify-center [&>button]:px-1.5 [&>button]:text-xs">
                <TabsTrigger value="all">{t("Tümü")}</TabsTrigger>
                <TabsTrigger value="published">{t("Yayında")}</TabsTrigger>
                <TabsTrigger value="scheduled">{t("Zamanlanan")}</TabsTrigger>
                <TabsTrigger value="draft">{t("Taslak")}</TabsTrigger>
                <TabsTrigger value="archived">{t("Arşiv")}</TabsTrigger>
              </TabsList>
            </Tabs>
            <ul className="divide-y divide-border">
              {shown.map((a) => (
                <Row
                  key={a.id}
                  id={a.id}
                  kind={a.kind}
                  title={a.title}
                  date={short.format(new Date(a.published_at ?? a.publish_at ?? a.created_at))}
                  pinned={a.pinned}
                  active={a.id === item?.id}
                  onClick={() => {
                    onPick(a.id);
                    setOpen(true);
                  }}
                >
                  {a.status === "published" ? (
                    <span className="flex items-center gap-2 text-xs text-foreground-muted">
                      <span className="flex-1">
                        <Bar value={a.read} total={a.recipients} />
                      </span>
                      {t("{read} / {recipients} okudu", { read: a.read, recipients: a.recipients })}
                    </span>
                  ) : (
                    <Badge className="self-start">{t(STATUS_LABEL[a.status]!)}</Badge>
                  )}
                </Row>
              ))}
            </ul>
            {shown.length === 0 && (
              <p className="text-sm text-foreground-muted">
                {all.length ? t("Duyuru yok.") : t("Henüz duyuru hazırlamadınız.")}
              </p>
            )}
          </div>
        }
        detail={item && <Detail key={`${item.id}-${version}`} a={item} actions={actions} />}
      />
    </div>
  );
}

function Detail({ a, actions }: { a: Managed; actions: ManageActions }) {
  const [details, setDetails] = useState<Details>();
  const sent = a.status === "published" || a.status === "archived";
  useEffect(() => {
    let live = true;
    supabase
      .rpc("announcement_details", { p_id: a.id, p_manage: true })
      .then(({ data }) => live && setDetails(data as unknown as Details | undefined));
    return () => {
      live = false;
    };
  }, [a.id]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AnnouncementIcon kind={a.kind} className="size-12" />
          <div className="min-w-0">
            <h2 className="font-heading text-xl font-semibold break-words">{a.title}</h2>
            <p className="text-sm text-foreground-muted">
              {[
                KIND_LABEL[asKind(a.kind)],
                a.publish_at
                  ? long.format(new Date(a.publish_at))
                  : long.format(new Date(a.published_at ?? a.created_at)),
                AUDIENCES[a.audience].label,
              ].join(", ")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {a.status === "published" && (
            <Button variant="ghost" size="sm" onClick={() => actions.pin(a.id, !a.pinned)}>
              <Pin />
              {a.pinned ? t("Sabitlemeyi kaldır") : t("Başa sabitle")}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => actions.copy(a.id)}>
            <Copy />
            {t("Çoğalt")}
          </Button>
          {a.status === "published" && (
            <>
              <Button variant="ghost" size="sm" onClick={() => actions.remove(a)}>
                {t("Arşivle")}
              </Button>
              {(a.read < a.recipients || (a.require_ack && a.acked < a.recipients)) && (
                <Button size="sm" onClick={() => actions.remind(a.id)}>
                  <Bell />
                  {t("Okumayanlara hatırlat")}
                </Button>
              )}
            </>
          )}
          {a.status === "scheduled" && (
            <Button variant="secondary" size="sm" onClick={() => actions.unschedule(a.id)}>
              {t("Zamanlamayı kaldır")}
            </Button>
          )}
          {a.status === "draft" && (
            <>
              <Button variant="ghost" size="sm" onClick={() => actions.remove(a)}>
                {t("Sil")}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => actions.edit(a.id)}>
                <Pencil />
                {t("Düzenle")}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => actions.schedule(a)}>
                <CalendarClock />
                {t("Zamanla")}
              </Button>
              <Button size="sm" onClick={() => actions.publish(a)}>
                {t("Yayınla")}
              </Button>
            </>
          )}
        </div>
      </div>
      {sent ? (
        <Report a={a} />
      ) : (
        <Section title={t("Metin")}>
          <Body id={a.id} />
        </Section>
      )}
      {details && details.files.length + details.links.length > 0 && (
        <Section title={t("Ekler ve bağlantılar")}>
          <Attachments details={details} />
        </Section>
      )}
    </>
  );
}

function Body({ id }: { id: string }) {
  const [body, setBody] = useState<string>();
  useEffect(() => {
    let live = true;
    supabase
      .from("announcements")
      .select("body")
      .eq("id", id)
      .single()
      .then(({ data }) => live && setBody((data?.body as string | undefined) ?? ""));
    return () => {
      live = false;
    };
  }, [id]);
  if (body === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  return <RichText markdown={body} className="max-w-[68ch] text-base leading-7" />;
}

/** Every row of the report; one request returns at most 1000. */
async function loadReport(id: string): Promise<ReportRow[] | null> {
  const all: ReportRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .rpc("announcement_report", { p_id: id })
      .range(from, from + 999);
    if (error) return null;
    all.push(...((data as ReportRow[] | null) ?? []));
    if ((data?.length ?? 0) < 1000) return all;
  }
}

function Report({ a }: { a: Managed }) {
  const panel = usePanel();
  const still = useReducedMotion();
  const [rows, setRows] = useState<ReportRow[] | null>();
  const [who, setWho] = useState("all");
  const [department, setDepartment] = useState<string | null>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    let live = true;
    void loadReport(a.id).then((r) => live && setRows(r));
    return () => {
      live = false;
    };
  }, [a.id]);

  if (rows === null)
    return <Alert title={t("Rapor yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>;
  if (!rows || !a.published_at)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;

  const invited = rows.filter((r) => !r.late);
  const late = rows.filter((r) => r.late);
  const unread = invited.filter((r) => !r.read_at);
  const departments = departmentStats(rows);
  const noDepartment = t("Bölümsüz");
  const people = (who === "late" ? late : who === "none" ? unread : invited).filter(
    (r) =>
      (department === undefined || r.department === department) && matches(r.full_name, search),
  );
  const pages = Math.max(1, Math.ceil(people.length / PAGE));
  const at = Math.min(page, pages - 1);
  const summary = t("{read} / {recipients} okudu", { read: a.read, recipients: a.recipients });
  const firm = { tenantId: panel.tenantId, tenantName: panel.tenantName };

  return (
    <>
      <div className="flex flex-wrap items-center gap-8">
        <Suspense fallback={<div className="size-44 shrink-0" />}>
          <ReadRings
            read={a.read}
            acked={a.require_ack ? a.acked : undefined}
            total={a.recipients}
            label={t("okundu")}
          />
        </Suspense>
        <dl className="flex flex-col gap-3 text-sm">
          {(
            [
              ["bg-primary", t("Okudu"), a.read],
              ...(a.require_ack ? [["bg-success", t("Onayladı"), a.acked]] : []),
              ["bg-foreground/20", t("Henüz okumadı"), a.recipients - a.read],
            ] as [string, string, number][]
          ).map(([tone, label, n]) => (
            <div key={label} className="flex items-center gap-3">
              <span aria-hidden className={cn("size-2.5 rounded-full", tone)} />
              <dt className="w-32 text-foreground-muted">{label}</dt>
              <dd className="font-heading text-lg font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        <div className="min-w-64 flex-1">
          <p className="text-xs text-foreground-muted">{t("Yayından sonra okuyan sayısı")}</p>
          <Suspense fallback={<div className="h-44" />}>
            <ReadTimeline
              label={t("Okuyan")}
              data={readTimeline(rows, a.published_at).map((p) => ({
                x: durationLabel(p.after),
                read: p.read,
              }))}
            />
          </Suspense>
        </div>
      </div>
      {departments.length > 1 && (
        <Section title={t("Bölümlere göre okunma")}>
          <ol className="flex flex-col gap-1">
            {departments.map((d) => (
              <li key={d.name ?? ""}>
                <button
                  type="button"
                  aria-pressed={department === d.name}
                  onClick={() => {
                    setDepartment(department === d.name ? undefined : d.name);
                    setPage(0);
                  }}
                  className={cn(
                    "grid w-full grid-cols-[minmax(5rem,9rem)_minmax(0,1fr)_3rem] items-center gap-3 rounded-control px-2 py-1.5 text-left text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary",
                    department === d.name && "bg-primary/10",
                  )}
                >
                  <span className="truncate">{d.name ?? noDepartment}</span>
                  <span className="relative h-6 overflow-hidden rounded-md bg-surface-muted">
                    <motion.span
                      initial={still ? false : { width: 0 }}
                      animate={{ width: `${d.share}%` }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                      className="absolute inset-y-0 left-0 rounded-md bg-linear-to-r from-primary/55 to-primary"
                    />
                  </span>
                  <span className="text-right font-medium tabular-nums">%{d.share}</span>
                  <span className="sr-only">
                    {t("{read} / {recipients} okudu", { read: d.read, recipients: d.total })}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </Section>
      )}
      <PollBox id={a.id} report />
      <Section
        title={
          department === undefined
            ? t("Kişiler")
            : t("Kişiler: {name}", { name: department ?? noDepartment })
        }
        action={
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => reportCsv(a.title, rows)}>
              <Download />
              CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void reportPdf(firm, a.title, summary, rows).catch(() =>
                  toast.error(t("PDF hazırlanamadı")),
                )
              }
            >
              <Download />
              PDF
            </Button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="search"
            className="min-w-48 flex-1"
            placeholder={t("Kişi ara")}
            aria-label={t("Kişi ara")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
          <Tabs
            value={who}
            onValueChange={(v) => {
              setWho(v);
              setPage(0);
            }}
          >
            <TabsList className="max-w-full [&>button]:flex-1 [&>button]:justify-center [&>button]:px-2 [&>button]:text-xs">
              <TabsTrigger value="all">
                {t("Herkes {count}", { count: invited.length })}
              </TabsTrigger>
              <TabsTrigger value="none">
                {t("Okumayan {count}", { count: unread.length })}
              </TabsTrigger>
              <TabsTrigger value="late">
                {t("Sonradan {count}", { count: late.length })}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {who === "late" && (
          <p className="text-xs text-foreground-muted">
            {t("Yayından sonra kitleye girenler. Bildirim almazlar, okunma oranına katılmazlar.")}
          </p>
        )}
        <ul className="divide-y divide-border">
          {people.slice(at * PAGE, (at + 1) * PAGE).map((r) => (
            <li key={r.employee_id} className="flex min-h-14 items-center gap-3 py-1 text-sm">
              <Avatar name={r.full_name} id={r.employee_id} size={32} />
              <span className="min-w-0 flex-1">
                {r.full_name}
                <span className="block text-xs text-foreground-muted">
                  {r.department ?? noDepartment}
                </span>
              </span>
              <span className="flex items-center gap-2 text-right text-xs text-foreground-muted">
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    r.acked_at ? "bg-success" : r.read_at ? "bg-primary" : "bg-foreground/20",
                  )}
                />
                {readerState(r)}
              </span>
            </li>
          ))}
        </ul>
        {people.length === 0 && <p className="text-sm text-foreground-muted">{t("Kimse yok.")}</p>}
        {pages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-sm text-foreground-muted">
            <span className="tabular-nums">
              {at * PAGE + 1}-{Math.min((at + 1) * PAGE, people.length)} /{" "}
              {t("{count} kişi", { count: people.length })}
            </span>
            <span className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                aria-label={t("Önceki sayfa")}
                disabled={at === 0}
                onClick={() => setPage(at - 1)}
              >
                <ChevronLeft />
              </Button>
              <span className="tabular-nums">
                {at + 1} / {pages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                aria-label={t("Sonraki sayfa")}
                disabled={at >= pages - 1}
                onClick={() => setPage(at + 1)}
              >
                <ChevronRight />
              </Button>
            </span>
          </div>
        )}
      </Section>
    </>
  );
}
