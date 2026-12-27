import { AvatarGroup, AvatarGroupTooltip } from "@animate-ui/react/primitives/avatar-group";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { Alert, Avatar, EmptyState, OverviewSkeleton, Page, cn, usePolled } from "@motivera/ui";
import type { AnimatedIcon } from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  ArrowRight,
  CalendarDays,
  Gift,
  PartyPopper,
  TriangleAlert,
  UsersRound,
} from "@motivera/ui/icons";
import { MotionConfig, motion } from "motion/react";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import type { Charts, Done } from "./overview-charts";
import { Columns, Part } from "./overview-parts";

// The chart library loads only when there is something to draw.
const load = () => import("./overview-charts");
const Trends = lazy(async () => ({ default: (await load()).Trends }));
const Departments = lazy(async () => ({ default: (await load()).Departments }));
const AwayDays = lazy(async () => ({ default: (await load()).AwayDays }));
const Rings = lazy(async () => ({ default: (await load()).Rings }));
const News = lazy(async () => ({ default: (await load()).News }));
const Sparkline = lazy(async () => ({ default: (await load()).Sparkline }));

interface Person {
  id: string;
  name: string;
  /** Their card opens for the caller. */
  can_open: boolean;
}

type Trend = { month: string; count: number }[];
/** overview_trends: the last twelve months of the counts at the top. */
export type Trends12 = Partial<
  Record<"requests_waiting" | "checklists_open" | "assets_out", Trend>
>;

export interface Data {
  me?: {
    approvals: number;
    flow_tasks?: number;
    tasks: number;
    tasks_overdue: number;
    documents: number;
    assets: number;
  };
  firm: {
    away?: Person[];
    away_total?: number;
    people?: (Person & { kind: "birthday" | "hire" | "anniversary" })[];
    headcount?: number;
    joined?: number;
    probation_ending?: number;
    requests_waiting?: number;
    documents_expiring?: number;
    documents_unconfirmed?: number;
    documents_required?: number;
    checklists_open?: number;
    checklists_overdue?: number;
    checklist_tasks?: number;
    checklist_done?: number;
    assets_out?: number;
    assets_unconfirmed?: number;
    assets_with_leavers?: number;
  };
}

const today = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "full" });
const iso = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

/** Özet: what waits for me and how the firm looks. Sections appear only for what the person may see. */
export function Overview({
  initial,
}: {
  /** Dev preview only: sample numbers instead of a load. */
  initial?: { data: Data; charts: Charts; trends: Trends12 };
}) {
  const { tenantId, slug } = usePanel();
  const read = useCallback(() => supabase.rpc("overview", { p_tenant_id: tenantId }), [tenantId]);
  const polled = usePolled<Data>(initial ? null : read);
  const data = initial?.data ?? polled.data;
  const { failed } = polled;
  // History moves slowly: once per visit, not with the minute refresh. Without an answer no charts show.
  const [charts, setCharts] = useState(initial?.charts);
  const [trends, setTrends] = useState(initial?.trends);
  useEffect(() => {
    if (initial) return;
    let on = true;
    void supabase.rpc("overview_charts", { p_tenant_id: tenantId }).then(({ data: d }) => {
      if (on && d) setCharts(d as Charts);
    });
    void supabase.rpc("overview_trends", { p_tenant_id: tenantId }).then(({ data: d }) => {
      if (on && d) setTrends(d as Trends12);
    });
    return () => {
      on = false;
    };
  }, [initial, tenantId]);

  const f = data?.firm;
  const away = f?.away_total ?? 0;
  return (
    <Page
      title={t("Genel bakış")}
      description={today.format(new Date())}
      actions={
        away > 0 && (
          <Link
            to={`/${slug}/izin-takvimi?gun=${iso()}`}
            className="flex min-h-11 items-center gap-3 rounded-full text-sm"
          >
            <span aria-hidden className="flex [&>*+*]:-ml-2">
              {f!.away!.slice(0, 4).map((p) => (
                <Avatar key={p.id} name={p.name} id={p.id} size={36} />
              ))}
            </span>
            <span className="text-foreground-muted">
              {t("{count} kişi bugün izinde", { count: away })}
            </span>
          </Link>
        )
      }
    >
      {!data ? (
        failed ? (
          <Alert tone="danger">{t("Genel bakış yüklenemedi. Sayfayı yenileyin.")}</Alert>
        ) : (
          <OverviewSkeleton />
        )
      ) : (
        <MotionConfig reducedMotion="user">
          <div className="flex flex-col gap-12">
            {failed && (
              <Alert tone="danger">
                {t("Genel bakış yenilenemedi. Aşağıdaki bilgi eski olabilir.")}
              </Alert>
            )}
            <Content data={data} charts={charts} trends={trends} slug={slug} />
          </div>
        </MotionConfig>
      )}
    </Page>
  );
}

function Content({
  data,
  charts,
  trends,
  slug,
}: {
  data: Data;
  charts?: Charts;
  trends?: Trends12;
  slug: string;
}) {
  const { me, firm: f } = data;
  const to = (page: string) => `/${slug}/${page}`;

  const rings: Done[] = [];
  if (f.checklist_tasks)
    rings.push({
      label: t("Giriş/çıkış görevleri"),
      done: f.checklist_done ?? 0,
      total: f.checklist_tasks,
      note: t("{done} / {total} tamam", {
        done: f.checklist_done ?? 0,
        total: f.checklist_tasks,
      }),
      to: to("surecler?sekme=takip"),
    });
  if (f.assets_out)
    rings.push({
      label: t("Zimmet teslim onayı"),
      done: f.assets_out - (f.assets_unconfirmed ?? 0),
      total: f.assets_out,
      note: t("{count} teslim onayı bekliyor", { count: f.assets_unconfirmed ?? 0 }),
      to: to("zimmet?goster=onaysiz"),
    });
  if (f.documents_required)
    rings.push({
      label: t("Evrak onayı"),
      done: f.documents_required - (f.documents_unconfirmed ?? 0),
      total: f.documents_required,
      note: t("{count} evrak onayı eksik", { count: f.documents_unconfirmed ?? 0 }),
      to: to("evrak?goster=onaysiz"),
    });

  // Any firm-wide number means the person looks after something.
  const manages = [
    f.probation_ending,
    f.documents_expiring,
    f.checklists_overdue,
    f.assets_with_leavers,
  ].some((n) => n !== undefined);

  return (
    <>
      <Numbers data={data} charts={charts} trends={trends} slug={slug} />
      <Suspense fallback={<div className="h-72 rounded-shell bg-surface-muted" />}>
        <Columns
          wide
          parts={[
            charts && (charts.headcount || charts.requests_monthly || charts.leave) && (
              <Trends key="trends" charts={charts} slug={slug} />
            ),
            f.people && <Today key="today" people={f.people} slug={slug} />,
          ]}
        />
        <Columns
          parts={[
            me && <Mine key="mine" me={me} slug={slug} />,
            manages && <Attention key="attention" firm={f} slug={slug} />,
            !!charts?.departments?.length && (
              <Departments key="departments" charts={charts} slug={slug} />
            ),
          ]}
        />
        <Columns
          wide
          parts={[
            charts?.away_days && <AwayDays key="away" days={charts.away_days} slug={slug} />,
            rings.length > 0 && <Rings key="rings" rings={rings} slug={slug} />,
          ]}
        />
        {charts?.announcements && <News items={charts.announcements} slug={slug} />}
      </Suspense>
    </>
  );
}

const monthName = new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" });
const points = (rows: { month: string; value: number }[] | undefined) =>
  rows?.map((r) => ({ label: monthName.format(new Date(`${r.month}T00:00:00`)), value: r.value }));
const counts = (rows: Trend | undefined) =>
  points(rows?.map((r) => ({ month: r.month, value: r.count })));

function Numbers({
  data,
  charts,
  trends,
  slug,
}: {
  data: Data;
  charts?: Charts;
  trends?: Trends12;
  slug: string;
}) {
  const f = data.firm;
  const figures: {
    page: keyof typeof MODULE_ICONS;
    to: string;
    label: string;
    value: number | undefined;
    note: string;
    spark?: { label: string; value: number }[];
  }[] = [
    {
      page: "personel",
      to: "personel?durum=calisan",
      label: t("Aktif çalışan"),
      value: f.headcount,
      note: f.joined
        ? t("Son 30 günde {count} yeni", { count: f.joined })
        : t("Son 30 günde yeni giriş yok"),
      spark: points(charts?.headcount?.map((h) => ({ month: h.month, value: h.total }))),
    },
    {
      page: "talepler",
      to: "raporlar",
      label: t("Onay bekleyen talep"),
      value: f.requests_waiting,
      spark: counts(trends?.requests_waiting),
      note: f.requests_waiting ? t("Firma genelinde") : t("Bekleyen talep yok"),
    },
    {
      page: "surecler",
      to: "surecler?sekme=takip",
      label: t("Açık işe giriş/çıkış listesi"),
      value: f.checklists_open,
      spark: counts(trends?.checklists_open),
      note: f.checklists_overdue
        ? t("{count} görev gecikmiş", { count: f.checklists_overdue })
        : t("Geciken görev yok"),
    },
    {
      page: "zimmet",
      to: "zimmet",
      label: t("Çalışanlardaki zimmet"),
      value: f.assets_out,
      spark: counts(trends?.assets_out),
      note: f.assets_unconfirmed
        ? t("{count} teslim onayı bekliyor", { count: f.assets_unconfirmed })
        : t("Teslim onayları tamam"),
    },
  ];
  const shown = figures.filter((x) => x.value !== undefined);
  if (!shown.length) return null;
  return (
    <ul className="grid grid-cols-2 gap-y-8 border-t border-border pt-7 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none lg:divide-x lg:divide-border">
      {shown.map((n) => {
        const Icon = MODULE_ICONS[n.page];
        return (
          <li key={n.page} className="min-w-0 pr-4 lg:px-8 lg:first:pl-0 lg:last:pr-0">
            <Link to={`/${slug}/${n.to}`} className="group flex flex-col gap-2 rounded-control">
              {/* On a phone a label may take two lines; both columns keep that room. */}
              <span className="flex items-center gap-1.5 text-sm text-foreground-muted group-hover:text-foreground max-lg:min-h-10">
                <Icon aria-hidden className="size-4 shrink-0" />
                <span>{n.label}</span>
              </span>
              {/* Same height in every column, so labels, numbers and notes sit on one line each. */}
              <span className="flex h-14 items-center gap-4">
                <span className="font-heading text-5xl font-semibold tracking-tight tabular-nums">
                  <SlidingNumber number={n.value!} />
                </span>
                {n.spark && n.spark.length > 0 && (
                  <span className="min-w-0 flex-1 max-sm:hidden">
                    <Suspense>
                      {/* The number refreshes every minute, the history once: the line ends on the number. */}
                      <Sparkline
                        points={[...n.spark.slice(0, -1), { ...n.spark.at(-1)!, value: n.value! }]}
                      />
                    </Suspense>
                  </span>
                )}
              </span>
              <span className="text-xs text-foreground-muted">{n.note}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const SHOWN = 4;

function Today({ people, slug }: { people: NonNullable<Data["firm"]["people"]>; slug: string }) {
  const groups: { kind: string; title: string; when: string; icon: AnimatedIcon }[] = [
    { kind: "hire", title: t("Aramıza katılanlar"), when: t("Son 7 gün"), icon: UsersRound },
    { kind: "birthday", title: t("Doğum günleri"), when: t("Bugün"), icon: Gift },
    { kind: "anniversary", title: t("İş yıl dönümleri"), when: t("Bugün"), icon: PartyPopper },
  ];
  return (
    <Part
      title={t("Bugün")}
      icon={CalendarDays}
      to={`/${slug}/izin-takvimi?gun=${iso()}`}
      link={t("İzin takvimi")}
    >
      {/* Alone on its row (no charts to sit beside) the three groups stand next to each other. */}
      <div className="@container">
        <ul className="flex flex-col divide-y divide-border @2xl:grid @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
          {groups.map((g) => {
            const list = people.filter((p) => p.kind === g.kind);
            const rest = list.slice(SHOWN);
            return (
              <li
                key={g.kind}
                className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0 @2xl:px-8 @2xl:py-0 @2xl:first:pl-0 @2xl:last:pr-0"
              >
                <p className="flex items-center gap-2 text-sm">
                  <g.icon aria-hidden className="size-4 text-foreground-muted" />
                  <span className="font-medium">{g.title}</span>
                  <span className="ml-auto text-xs text-foreground-muted">{g.when}</span>
                </p>
                {list.length === 0 ? (
                  <p className="flex h-11 items-center text-sm text-foreground-muted">
                    {t("Kimse yok")}
                  </p>
                ) : (
                  <div className="flex items-center gap-3">
                    <AvatarGroup side="top" sideOffset={6} className="flex [&>*+*]:-ml-2">
                      {list.slice(0, SHOWN).map((p) => (
                        <Face key={p.id} person={p} slug={slug} />
                      ))}
                    </AvatarGroup>
                    <span
                      className="ml-auto text-sm text-foreground-muted tabular-nums"
                      title={rest.map((p) => p.name).join(", ") || undefined}
                    >
                      {t("{count} kişi", { count: list.length })}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Part>
  );
}

/** One face of a group: a link to the card only when the caller may open it. */
function Face({ person, slug, ...rest }: { person: Person; slug: string }) {
  const inside = (
    <>
      <Avatar name={person.name} id={person.id} size={44} />
      <AvatarGroupTooltip className="z-50 rounded-control bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-background">
        {person.name}
      </AvatarGroupTooltip>
    </>
  );
  return person.can_open ? (
    <Link
      to={`/${slug}/personel/${person.id}`}
      aria-label={person.name}
      className="flex rounded-full"
      {...rest}
    >
      {inside}
    </Link>
  ) : (
    <span role="img" aria-label={person.name} className="flex rounded-full" {...rest}>
      {inside}
    </span>
  );
}

function Mine({ me, slug }: { me: NonNullable<Data["me"]>; slug: string }) {
  // Open tasks from the chat count as waiting work, as in the inbox badge.
  const { tenantId, features } = usePanel();
  const [chat, setChat] = useState(0);
  useEffect(() => {
    if (features.has("chat"))
      void supabase.rpc("chat_my_tasks", { p_tenant_id: tenantId }).then(({ data }) => {
        setChat((data as unknown[] | null)?.length ?? 0);
      });
  }, [tenantId, features]);
  const rows = [
    { label: t("Onayınızı bekleyen"), count: me.approvals, to: "onaylar" },
    { label: t("Yanıtınızı bekleyen iş"), count: (me.flow_tasks ?? 0) + chat, to: "onaylar" },
    {
      label: me.tasks_overdue
        ? t("Göreviniz, {count} tanesi gecikmiş", { count: me.tasks_overdue })
        : t("Göreviniz"),
      count: me.tasks,
      to: "surecler",
    },
    { label: t("Onaylamanız gereken evrak"), count: me.documents, to: "evrak" },
    { label: t("Teslim onayı bekleyen zimmetiniz"), count: me.assets, to: "zimmet" },
  ].filter((r) => r.count > 0);
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return (
    <Part
      title={t("Sizi bekleyenler")}
      icon={MODULE_ICONS.onaylar}
      to={`/${slug}/onaylar`}
      link={t("Onay kutusu")}
    >
      {total === 0 ? (
        <EmptyState
          illustration="clear"
          title={t("Hepsi tamam")}
          description={t("Şu an sizi bekleyen bir iş yok.")}
        />
      ) : (
        <>
          <p className="flex items-baseline gap-2">
            <span className="font-heading text-5xl font-semibold tabular-nums">
              <SlidingNumber number={total} />
            </span>
            <span className="text-sm text-foreground-muted">{t("iş sizde")}</span>
          </p>
          <div aria-hidden className="flex h-3 gap-1">
            {rows.map((r, i) => (
              <motion.span
                key={r.label}
                initial={{ flexGrow: 0 }}
                animate={{ flexGrow: r.count }}
                transition={{ duration: 0.6, ease: [0.2, 0, 0, 1] }}
                className="basis-0 rounded-full"
                style={{ background: `var(--chart-${i + 1})` }}
              />
            ))}
          </div>
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((r, i) => (
              <li key={r.label}>
                <Link
                  to={`/${slug}/${r.to}`}
                  className="group flex items-center gap-3 py-3 text-sm"
                >
                  <span
                    aria-hidden
                    className="size-2.5 rounded-full"
                    style={{ background: `var(--chart-${i + 1})` }}
                  />
                  <span className="flex-1">{r.label}</span>
                  <span className="font-semibold tabular-nums">{r.count}</span>
                  <ArrowRight className="size-4 text-foreground-muted transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Part>
  );
}

function Attention({ firm: f, slug }: { firm: Data["firm"]; slug: string }) {
  const rows = [
    {
      icon: MODULE_ICONS.surecler,
      text: t("Gecikmiş süreç görevi"),
      count: f.checklists_overdue,
      to: "surecler?sekme=takip",
      warn: true,
    },
    {
      icon: MODULE_ICONS.zimmet,
      text: t("Ayrılan kişilerde zimmet"),
      count: f.assets_with_leavers,
      to: "zimmet?goster=ayrilanda",
      warn: true,
    },
    {
      icon: MODULE_ICONS.evrak,
      text: t("Süresi 30 gün içinde dolan evrak"),
      count: f.documents_expiring,
      to: "evrak?goster=suresi",
      warn: true,
    },
    {
      icon: MODULE_ICONS.zimmet,
      text: t("Zimmet teslim onayı bekliyor"),
      count: f.assets_unconfirmed,
      to: "zimmet?goster=onaysiz",
    },
    {
      icon: MODULE_ICONS.evrak,
      text: t("Eksik evrak onayı"),
      count: f.documents_unconfirmed,
      to: "evrak?goster=onaysiz",
    },
    {
      icon: MODULE_ICONS.personel,
      text: t("Deneme süresi 30 gün içinde bitiyor"),
      count: f.probation_ending,
      to: "personel?deneme=1",
    },
  ].filter((r) => !!r.count);
  return (
    <Part title={t("Dikkat gerekenler")} icon={TriangleAlert}>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Dikkat gerektiren bir şey yok.")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.text}>
              <Link to={`/${slug}/${r.to}`} className="group flex items-center gap-3 py-3 text-sm">
                <r.icon
                  aria-hidden
                  className={cn(
                    "size-[1.125rem] shrink-0",
                    r.warn ? "text-warning" : "text-foreground-muted",
                  )}
                />
                <span className="flex-1">{r.text}</span>
                <span className="font-heading text-2xl font-semibold tabular-nums">{r.count}</span>
                <ArrowRight className="size-4 text-foreground-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}
