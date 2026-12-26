import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@motivera/ui";
import { CHART_COLORS, Donut, Ring, TimeChart } from "@motivera/ui/charts";
import { dateLocale, t } from "@motivera/ui/i18n";
import { CalendarDays, ChartColumn, Megaphone, SquareKanban, UsersRound } from "@motivera/ui/icons";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { recordLink } from "../lib/asked-record";
import { Part } from "./overview-parts";

export { Sparkline } from "@motivera/ui/charts";

/** overview_charts: a part is missing when the person may not see what it counts. */
export interface Charts {
  headcount?: { month: string; total: number }[];
  departments?: { name: string; count: number }[];
  departments_total?: number;
  moves?: { month: string; joined: number; left: number }[];
  requests_monthly?: { month: string; approved: number; waiting: number; rejected: number }[];
  leave?: { month: string; days: number }[];
  away_days?: { date: string; count: number }[];
  announcements?: { id: string; title: string; at: string; read?: number; total?: number }[];
}

const at = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);
const month = new Intl.DateTimeFormat(dateLocale(), { month: "short" });
const day = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "short" });
const dayNumber = new Intl.DateTimeFormat(dateLocale(), { day: "numeric" });
const weekday = new Intl.DateTimeFormat(dateLocale(), { weekday: "short" });

export function Trends({ charts, slug }: { charts: Charts; slug: string }) {
  const navigate = useNavigate();
  const { headcount, moves, requests_monthly: requests, leave } = charts;
  const views = [
    headcount && {
      key: "headcount",
      label: t("Çalışan sayısı"),
      to: `/${slug}/personel?durum=calisan`,
      kind: "area" as const,
      series: [{ key: "total", label: t("Çalışan") }],
      data: headcount.map((h) => ({ x: month.format(at(h.month)), total: h.total })),
      empty: t("Henüz gösterilecek kayıt yok."),
    },
    moves && {
      key: "moves",
      label: t("Giriş ve çıkış"),
      to: `/${slug}/raporlar`,
      kind: "bar" as const,
      stacked: false,
      series: [
        { key: "joined", label: t("Giren") },
        { key: "left", label: t("Ayrılan") },
      ],
      data: moves.map(({ month: m, ...r }) => ({ x: month.format(at(m)), ...r })),
      empty: t("Bu dönemde giriş ya da çıkış yok."),
    },
    requests && {
      key: "requests",
      label: t("Talepler"),
      to: `/${slug}/raporlar`,
      kind: "bar" as const,
      series: [
        { key: "approved", label: t("Onaylanan") },
        { key: "waiting", label: t("Bekleyen") },
        { key: "rejected", label: t("Reddedilen") },
      ],
      data: requests.map(({ month: m, ...r }) => ({ x: month.format(at(m)), ...r })),
      empty: t("Bu dönemde talep yok."),
    },
    leave && {
      key: "leave",
      label: t("Kullanılan izin"),
      to: `/${slug}/izin-takvimi`,
      kind: "area" as const,
      series: [{ key: "days", label: t("Gün") }],
      data: leave.map((l) => ({ x: month.format(at(l.month)), days: l.days })),
      empty: t("Bu dönemde onaylı izin yok."),
    },
  ].filter((v) => !!v);
  const [picked, setPicked] = useState("requests");
  const current = views.find((v) => v.key === picked) ?? views[0];
  if (!current) return null;
  return (
    <Part title={current.label} icon={ChartColumn} to={current.to} link={t("Ayrıntıya git")}>
      <Tabs value={current.key} onValueChange={setPicked}>
        <TabsList className="w-fit max-w-full">
          {views.map((v) => (
            <TabsTrigger key={v.key} value={v.key}>
              {v.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {views.map((v) => (
          <TabsContent key={v.key} value={v.key} className="mt-8">
            <TimeChart
              flush
              kind={v.kind}
              stacked={v.stacked}
              caption={v.label}
              series={v.series}
              data={v.data}
              empty={v.empty}
              onSelect={() => void navigate(v.to)}
            />
          </TabsContent>
        ))}
      </Tabs>
    </Part>
  );
}

export function Departments({ charts, slug }: { charts: Charts; slug: string }) {
  const navigate = useNavigate();
  const [active, setActive] = useState<number>();
  const all = charts.departments ?? [];
  const total = charts.departments_total ?? all.reduce((sum, d) => sum + d.count, 0);
  const everyone = `/${slug}/personel?durum=calisan`;
  // Five colours: the four largest, then the rest together.
  const top = all.slice(0, 4).map((d) => ({
    ...d,
    to: `${everyone}&departman=${encodeURIComponent(d.name)}`,
  }));
  const rest = total - top.reduce((sum, d) => sum + d.count, 0);
  const parts = rest > 0 ? [...top, { name: t("Diğer"), count: rest, to: everyone }] : top;
  const shown = active === undefined ? undefined : parts[active];
  return (
    <Part
      title={t("Departmanlar")}
      icon={UsersRound}
      to={`/${slug}/organizasyon`}
      link={t("Organizasyon")}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="relative size-44">
          <Donut
            parts={parts}
            active={active}
            onActive={setActive}
            onSelect={(i) => void navigate(parts[i]!.to)}
          />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-heading text-3xl font-semibold tabular-nums">
              {shown?.count ?? total}
            </span>
            <span className="max-w-24 truncate text-xs text-foreground-muted">
              {shown?.name ?? t("kişi")}
            </span>
          </div>
        </div>
        <ul className="flex w-full flex-col">
          {parts.map((d, i) => (
            <li key={d.name}>
              <Link
                to={d.to}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(undefined)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(undefined)}
                className="flex items-center gap-2.5 rounded-control px-2 py-1.5 text-sm hover:bg-surface-muted"
              >
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ background: CHART_COLORS[i] }}
                />
                <span className="flex-1 truncate">{d.name}</span>
                <span className="font-medium tabular-nums">{d.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Part>
  );
}

export function AwayDays({ days, slug }: { days: NonNullable<Charts["away_days"]>; slug: string }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <Part
      title={t("14 günlük izin")}
      icon={CalendarDays}
      to={`/${slug}/izin-takvimi`}
      link={t("İzin takvimi")}
    >
      {/* Every day keeps its track, so a quiet fortnight still reads as fourteen days. */}
      <ul className="grid grid-cols-[repeat(14,minmax(0,1fr))]">
        {days.map((d) => (
          <li key={d.date}>
            <Link
              to={`/${slug}/izin-takvimi?gun=${d.date}`}
              aria-label={t("{date}: {count} kişi izinde", {
                date: day.format(at(d.date)),
                count: d.count,
              })}
              className="group flex flex-col items-center gap-1.5 rounded-control py-1 text-xs text-foreground-muted hover:text-foreground"
            >
              <span className="h-4 tabular-nums">{d.count || ""}</span>
              <span className="flex h-36 w-full max-w-8 items-end overflow-hidden rounded-md bg-surface-muted">
                <span
                  className="w-full rounded-md bg-chart-1 transition-opacity group-hover:opacity-80"
                  style={{ height: `${(d.count / max) * 100}%` }}
                />
              </span>
              <span className="tabular-nums">{dayNumber.format(at(d.date))}</span>
              <span>{weekday.format(at(d.date))}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Part>
  );
}

export interface Done {
  label: string;
  done: number;
  total: number;
  note: string;
  to: string;
}

export function Rings({ rings, slug }: { rings: Done[]; slug: string }) {
  return (
    <Part
      title={t("Tamamlanma durumu")}
      icon={SquareKanban}
      to={`/${slug}/raporlar`}
      link={t("Raporlar")}
    >
      <ul className="grid grid-cols-3 gap-5">
        {rings.map((r, i) => {
          // Never 100 while something is still missing.
          const percent = Math.floor((r.done / r.total) * 100);
          return (
            <li key={r.label}>
              <Link
                to={r.to}
                className="flex flex-col items-center gap-3 rounded-shell py-3 text-center hover:bg-surface-muted"
              >
                <span className="relative">
                  <Ring value={percent} color={CHART_COLORS[i]!} />
                  <span className="absolute inset-0 flex items-center justify-center font-heading text-lg font-semibold tabular-nums">
                    %{percent}
                  </span>
                </span>
                <span className="text-sm font-medium">{r.label}</span>
                <span className="text-xs text-foreground-muted">{r.note}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

export function News({
  items,
  slug,
}: {
  items: NonNullable<Charts["announcements"]>;
  slug: string;
}) {
  return (
    <Part title={t("Duyurular")} icon={Megaphone} to={`/${slug}/duyurular`}>
      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Henüz duyuru yok.")}</p>
      ) : (
        <ul className="grid gap-y-6 md:grid-cols-2 md:gap-x-8 xl:grid-cols-4">
          {items.map((n) => (
            <li
              key={n.id}
              className="min-w-0 border-border md:even:border-l md:even:pl-6 xl:[&:nth-child(3)]:border-l xl:[&:nth-child(3)]:pl-6"
            >
              <Button asChild variant="ghost" className="h-auto w-full justify-start p-0">
                <Link to={recordLink(`/${slug}/duyurular`, n.id)}>
                  <span className="flex w-full min-w-0 flex-col items-start gap-2 text-left">
                    <span className="w-full truncate text-sm font-medium">{n.title}</span>
                    {!!n.total && (
                      <span
                        aria-hidden
                        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
                      >
                        <span
                          className="block h-full rounded-full bg-chart-1"
                          style={{ width: `${((n.read ?? 0) / n.total) * 100}%` }}
                        />
                      </span>
                    )}
                    <span className="text-xs font-normal text-foreground-muted">
                      {day.format(at(n.at))}
                      {!!n.total &&
                        `, ${t("{read} / {total} okudu", { read: n.read ?? 0, total: n.total })}`}
                    </span>
                  </span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}
