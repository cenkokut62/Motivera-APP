import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  AvatarStack,
  Badge,
  Button,
  EmptyState,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  cn,
  toast,
} from "@motivera/ui";
import { ChevronLeft, ChevronRight, Clock3, Plus, Search, TriangleAlert } from "@motivera/ui/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AbsenceBlock } from "./absence-block";
import { AbsenceDialog } from "./absence-dialog";
import {
  type CalendarRow,
  addDays,
  bars,
  crowded,
  isPart,
  isoDay,
  monthRange,
  monthWeeks,
  onDay,
  people,
} from "./leave-calendar";

const monthFmt = new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" });
const monthName = new Intl.DateTimeFormat(dateLocale(), { month: "long" });
const dayFmt = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
const todayFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  weekday: "long",
});
const longDay = new Intl.DateTimeFormat(dateLocale(), { weekday: "long" });
const shortDay = new Intl.DateTimeFormat(dateLocale(), { weekday: "short" });
const date = (v: string) => new Date(`${v}T00:00:00`);
const span = (from: string, to: string) =>
  from === to ? dayFmt.format(date(from)) : dayFmt.formatRange(date(from), date(to));
/** 4 January 2027 is a Monday. */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => longDay.format(new Date(2027, 0, 4 + i)));
const part = (r: CalendarRow) =>
  r.start_time ? `${r.start_time}–${r.end_time}` : r.half ? t("Yarım gün") : "";

/** Who is on leave this month, as bars of people on a month grid; a day list on phones. */
export function LeaveCalendarPage() {
  const panel = usePanel();
  const today = isoDay(new Date());
  const asked = useSearchParams()[0].get("gun");
  const start = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
  const [cur, setCur] = useState({ y: date(start).getFullYear(), m: date(start).getMonth() });
  const [picked, setPicked] = useState(start);
  const [rows, setRows] = useState<CalendarRow[]>();
  const [near, setNear] = useState<CalendarRow[]>([]);
  const [off, setOff] = useState(new Map<string, string | null>());
  const [limit, setLimit] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [unit, setUnit] = useState("all");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<{ from: string; to: string; rows: CalendarRow[] }>();
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const { from, to } = monthRange(cur.y, cur.m);

  useEffect(() => {
    let stale = false;
    const range = { p_tenant_id: panel.tenantId, p_from: from, p_to: to };
    void Promise.all([
      supabase.rpc("leave_calendar", range),
      supabase.rpc("firm_days_off", range),
    ]).then(([leave, days]) => {
      if (stale) return;
      setError(!!leave.error);
      setRows((leave.data as CalendarRow[] | null) ?? []);
      const list = (days.data as { day: string; name: string | null }[] | null) ?? [];
      setOff(new Map(list.map((d) => [d.day, d.name])));
    });
    return () => {
      stale = true;
    };
  }, [panel.tenantId, from, to, panel.revision]);

  // The three figures on top stay about today whichever month is shown.
  useEffect(() => {
    void supabase
      .rpc("leave_calendar", {
        p_tenant_id: panel.tenantId,
        p_from: today,
        p_to: addDays(today, 7),
      })
      .then(({ data }) => setNear((data as CalendarRow[] | null) ?? []));
  }, [panel.tenantId, today, panel.revision]);

  useEffect(() => {
    void supabase
      .from("tenants")
      .select("leave_crowd_limit")
      .eq("id", panel.tenantId)
      .maybeSingle()
      .then(({ data }) =>
        setLimit((data as { leave_crowd_limit: number | null } | null)?.leave_crowd_limit ?? null),
      );
  }, [panel.tenantId]);

  async function saveLimit(value: string) {
    const next = value === "off" ? null : Number(value);
    const { error: e } = await supabase
      .from("tenants")
      .update({ leave_crowd_limit: next })
      .eq("id", panel.tenantId);
    if (e) return toast.error(t("Kaydedilemedi"));
    setLimit(next);
  }

  const weeks = useMemo(() => monthWeeks(cur.y, cur.m), [cur]);
  const days = weeks.flat().filter(Boolean);
  const units = [
    ...new Map(
      (rows ?? []).flatMap((r) => (r.department_id ? [[r.department_id, r.department ?? ""]] : [])),
    ),
  ].sort((a, b) => a[1]!.localeCompare(b[1]!, "tr"));
  const shown = (rows ?? []).filter(
    (r) =>
      (status === "all" ||
        (status === "pending" ? r.pending : status === "part" ? isPart(r) : !r.pending)) &&
      (unit === "all" || r.department_id === unit) &&
      r.full_name.toLocaleLowerCase("tr").includes(query.trim().toLocaleLowerCase("tr")),
  );
  const warnings = limit
    ? crowded(
        rows ?? [],
        days.filter((d) => !off.has(d)),
        limit,
      )
    : [];
  const figures = [
    {
      label: t("Bugün izinde"),
      list: onDay(near, today).filter((r) => !r.pending),
      note: todayFmt.format(date(today)),
    },
    {
      label: t("Önümüzdeki 7 gün"),
      list: near.filter((r) => r.from_date > today),
      note: t("İzne çıkacaklar"),
    },
    {
      label: t("Onay bekleyen"),
      list: near.filter((r) => r.pending),
      note: t("Önümüzdeki 7 günde"),
    },
  ];

  // Phones: keep the picked day in the middle of the strip.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const day = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && day) el.scrollLeft = day.offsetLeft - el.offsetLeft - el.clientWidth / 2;
  }, [cur, rows]);
  const phoneDay = days.includes(picked) ? picked : from;

  const go = (d: Date) => {
    setRows(undefined);
    setUnit("all");
    setCur({ y: d.getFullYear(), m: d.getMonth() });
  };
  const goToday = () => {
    setPicked(today);
    if (today < from || today > to) go(date(today));
  };

  return (
    <Page
      title={t("İzin takvimi")}
      description={t("Görebildiğiniz çalışanların izinleri.")}
      actions={
        panel.permissions.has("employees.leave.edit") && (
          <Button onClick={() => setAdding(true)}>
            <Plus />
            {t("Devamsızlık ekle")}
          </Button>
        )
      }
    >
      <div className="grid gap-6 border-t border-border pt-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border">
        {figures.map((f) => (
          <div key={f.label} className="flex flex-col gap-1 sm:px-6 sm:first:pl-0">
            <span className="text-sm text-foreground-muted">{f.label}</span>
            <span className="flex items-center gap-3">
              <span className="font-heading text-2xl font-semibold tabular-nums">
                {people(f.list).length}
              </span>
              <AvatarStack people={people(f.list)} />
            </span>
            <span className="text-xs text-foreground-muted">{f.note}</span>
          </div>
        ))}
      </div>

      {warnings.map((w) => (
        <p
          key={w.name}
          className="flex items-start gap-2 rounded-control bg-warning/10 px-3 py-2 text-sm"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            {t(
              "{unit} biriminde {days} günlerinde {n} ve daha fazla kişi aynı anda izinde ya da onay bekliyor.",
              {
                unit: w.name,
                days: `${w.days.map((d) => date(d).getDate()).join(", ")} ${monthName.format(new Date(cur.y, cur.m, 1))}`,
                n: limit!,
              },
            )}
          </span>
        </p>
      ))}

      <div className="flex flex-col gap-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Önceki ay")}
              onClick={() => go(new Date(cur.y, cur.m - 1, 1))}
            >
              <ChevronLeft />
            </Button>
            <h2 className="min-w-32 text-center font-heading text-lg font-semibold capitalize">
              {monthFmt.format(new Date(cur.y, cur.m, 1))}
            </h2>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Sonraki ay")}
              onClick={() => go(new Date(cur.y, cur.m + 1, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
          <Button variant="secondary" size="sm" onClick={goToday}>
            {t("Bugün")}
          </Button>
          <div className="relative min-w-28 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
            <Input
              aria-label={t("Kişi ara")}
              placeholder={t("Kişi ara")}
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {(
            [
              [t("Birim"), unit, setUnit, [["all", t("Tüm birimler")], ...units]],
              [
                t("Durum"),
                status,
                setStatus,
                [
                  ["all", t("Tüm durumlar")],
                  ["approved", t("Onaylı izin")],
                  ["part", t("Yarım gün ya da saatlik")],
                  ["pending", t("Onay bekliyor", undefined, "approval")],
                ],
              ],
            ] as [string, string, (v: string) => void, string[][]][]
          ).map(([label, value, set, options]) => (
            <Select key={label} value={value} onValueChange={set}>
              <SelectTrigger aria-label={label} className="w-full sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map(([v, l]) => (
                  <SelectItem key={v} value={v!}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
        </div>

        {error ? (
          <p className="p-3 text-sm text-danger">{t("İzin takvimi yüklenemedi.")}</p>
        ) : rows === undefined ? (
          <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : (
          <>
            <div className="hidden md:block">
              <div className="grid grid-cols-7 border-b border-border text-xs font-medium text-foreground-muted">
                {WEEKDAYS.map((n) => (
                  <span key={n} className="truncate px-2 pb-2 capitalize">
                    {n}
                  </span>
                ))}
              </div>
              {weeks.map((week, w) => (
                <div
                  key={w}
                  className="grid min-h-28 grid-cols-7 grid-rows-[auto_2.25rem_2.25rem_1fr] border-b border-border"
                >
                  {week.map((d, i) => (
                    <div
                      key={i}
                      style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                      className={cn(
                        "border-l border-border/60 first:border-l-0",
                        off.has(d) && "bg-card",
                        d === today && "bg-accent-soft/60",
                        d && d === asked && "ring-2 ring-primary ring-inset",
                      )}
                    />
                  ))}
                  {week.map(
                    (d, i) =>
                      d && (
                        <span
                          key={d}
                          style={{ gridColumn: i + 1, gridRow: 1 }}
                          aria-current={d === asked ? "date" : undefined}
                          className="z-10 flex min-w-0 items-center gap-2 px-2 py-1.5"
                        >
                          <b
                            className={cn(
                              "flex size-6 shrink-0 items-center justify-center rounded-full text-sm tabular-nums",
                              d === today && "bg-primary text-primary-foreground",
                            )}
                          >
                            {date(d).getDate()}
                          </b>
                          {off.get(d) && (
                            <span className="truncate text-xs text-foreground-muted">
                              {off.get(d)}
                            </span>
                          )}
                        </span>
                      ),
                  )}
                  {[shown.filter((r) => !r.pending), shown.filter((r) => r.pending)].map(
                    (list, lane) =>
                      bars(week, list).map((bar) => {
                        const who = people(bar.rows);
                        return (
                          <button
                            key={`${lane}-${bar.from}`}
                            type="button"
                            onClick={() => setOpen(bar)}
                            aria-label={
                              lane
                                ? t("{days}: {count} kişi onay bekliyor", {
                                    days: span(bar.from, bar.to),
                                    count: who.length,
                                  })
                                : t("{days}: {count} kişi izinde", {
                                    days: span(bar.from, bar.to),
                                    count: who.length,
                                  })
                            }
                            style={{
                              gridColumn: `${bar.col} / span ${bar.size}`,
                              gridRow: lane + 2,
                            }}
                            className={cn(
                              "z-10 mx-1 flex h-8 min-w-0 items-center gap-2 self-center overflow-hidden rounded-full pr-3 pl-1 text-left text-xs font-medium transition-transform hover:-translate-y-0.5 motion-reduce:transform-none",
                              lane
                                ? "border border-dashed border-primary bg-background"
                                : "bg-accent-soft text-on-accent-soft ring-1 ring-primary/30 ring-inset",
                            )}
                          >
                            <AvatarStack size={24} max={bar.size > 1 ? 5 : 3} people={who} />
                            {bar.rows.some(isPart) && (
                              <Clock3 aria-hidden className="size-3.5 shrink-0" />
                            )}
                            {bar.size > 1 && (
                              <span className="truncate">
                                {who.length === 1 ? who[0]!.name : t("{n} kişi", { n: who.length })}
                              </span>
                            )}
                          </button>
                        );
                      }),
                  )}
                </div>
              ))}
            </div>

            {/* Phones: one day at a time instead of seven squeezed columns. */}
            <div className="flex flex-col gap-3 md:hidden">
              <div ref={strip} className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
                {days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={d === phoneDay}
                    onClick={() => setPicked(d)}
                    className={cn(
                      "flex w-11 shrink-0 flex-col items-center rounded-control py-1.5 text-xs",
                      d === phoneDay
                        ? "bg-primary text-primary-foreground"
                        : off.has(d)
                          ? "bg-card"
                          : "",
                    )}
                  >
                    <span className="opacity-70">{shortDay.format(date(d))}</span>
                    <b className="text-sm tabular-nums">{date(d).getDate()}</b>
                    <span
                      className={cn(
                        "size-1 rounded-full",
                        onDay(shown, d).length ? "bg-current" : "bg-transparent",
                      )}
                    />
                  </button>
                ))}
              </div>
              {off.get(phoneDay) && <p className="text-sm font-medium">{off.get(phoneDay)}</p>}
              {onDay(shown, phoneDay).length === 0 ? (
                <EmptyState title={t("Bu gün izinde kimse yok")} />
              ) : (
                <ul className="divide-y divide-border">
                  {onDay(shown, phoneDay).map((r) => (
                    <li key={`${r.run_id}-${r.from_date}-${r.start_time}`}>
                      <button
                        type="button"
                        onClick={() => setOpen({ from: phoneDay, to: phoneDay, rows: [r] })}
                        className="flex w-full items-center gap-3 py-3 text-left"
                      >
                        <Avatar name={r.full_name} id={r.employee_id} size={36} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium">{r.full_name}</span>
                          <span className="text-xs text-foreground-muted">
                            {[span(r.from_date, r.to_date), part(r)].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <Badge tone={r.pending ? "warning" : "accent"}>
                          {r.pending ? t("Bekliyor") : t("İzinli")}
                        </Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {shown.length === 0 && (
              <p className="hidden text-sm text-foreground-muted md:block">
                {rows.length === 0 ? t("Bu ay izinde kimse yok") : t("Süzgece uyan izin yok")}
              </p>
            )}
          </>
        )}

        <div className="flex flex-wrap items-center gap-4 text-xs text-foreground-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-6 rounded-full bg-accent-soft ring-1 ring-primary/30" />
            {t("Onaylı izin")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-6 rounded-full border border-dashed border-primary" />
            {t("Onay bekliyor", undefined, "approval")}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock3 className="size-3.5" />
            {t("Yarım gün ya da saatlik")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-6 rounded-sm bg-card ring-1 ring-border" />
            {t("Hafta sonu ve tatil")}
          </span>
          {panel.permissions.has("settings.edit") && (
            <span className="flex items-center gap-2 sm:ml-auto">
              {t("Birim uyarı sınırı")}
              <Select
                value={limit ? String(limit) : "off"}
                onValueChange={(v) => void saveLimit(v)}
              >
                <SelectTrigger aria-label={t("Birim uyarı sınırı")} className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">{t("Kapalı")}</SelectItem>
                  {[...new Set([2, 3, 4, 5, 6, 8, 10, 15, 20, ...(limit ? [limit] : [])])]
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {t("{n} kişi", { n })}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </span>
          )}
        </div>
      </div>

      <AbsenceBlock from={from} to={to} version={version} />

      <Sheet
        open={!!open}
        onOpenChange={(o) => !o && setOpen(undefined)}
        title={open ? span(open.from, open.to) : ""}
        description={open ? t("{n} kişi", { n: people(open.rows).length }) : ""}
      >
        <ul className="divide-y divide-border">
          {open?.rows.map((r) => (
            <li
              key={`${r.run_id}-${r.from_date}-${r.start_time}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
            >
              <Avatar name={r.full_name} id={r.employee_id} size={40} />
              <span className="flex min-w-0 flex-1 basis-40 flex-col">
                <span className="truncate text-sm font-medium">{r.full_name}</span>
                <span className="text-xs text-foreground-muted">
                  {[r.department, span(r.from_date, r.to_date), part(r)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Badge tone={r.pending ? "warning" : "success"}>
                {r.pending ? t("Bekliyor") : t("Onaylı")}
              </Badge>
              {r.pending && (
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/${panel.slug}/onaylar`}>{t("Onay kutusu")}</Link>
                </Button>
              )}
              {panel.permissions.has("employees.view") && (
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/${panel.slug}/personel/${r.employee_id}?sekme=izin`}>
                    {t("Kart")}
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Sheet>

      <AbsenceDialog
        open={adding}
        onOpenChange={setAdding}
        onSaved={() => setVersion((v) => v + 1)}
      />
    </Page>
  );
}
