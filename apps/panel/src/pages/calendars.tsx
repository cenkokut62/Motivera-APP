import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  AvatarStack,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Illustration,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { CalendarDays, Clock, PartyPopper, Pencil, Plus, Trash2, Users } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { every } from "../lib/every";
import { usePanel, type PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  dayHours,
  exceptionFor,
  formToWeek,
  weekError,
  weekToForm,
  workHours,
  type Week,
} from "./calendar-week";
import { DayList, Members, WeekEditor, YearMap, type Member } from "./calendar-views";
import { own } from "./payroll-section";

export interface Calendar {
  id: string;
  name: string;
  is_default: boolean;
  week: Week;
}
export interface Exception {
  id: string;
  calendar_id: string | null;
  day: string;
  name: string;
  hours: [string, string][] | null;
}
export interface Holiday {
  day: string;
  name: string;
  half_day: boolean;
}
export interface CalendarData {
  calendars: Calendar[];
  exceptions: Exception[];
  holidays: Holiday[];
  /** Cards the viewer may see, without people who left. */
  members: Member[];
}

const fullFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  weekday: "long",
});
const at = (iso: string) => new Date(`${iso}T12:00:00`);
const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The week that applies while the firm has no calendar (private.calendar_day_hours). */
const BUILT_IN: Calendar = {
  id: "",
  name: "",
  is_default: true,
  week: Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["09:00", "18:00"]]])) as Week,
};

async function load(panel: PanelState): Promise<CalendarData> {
  const tenantId = panel.tenantId;
  const year = `${new Date().getFullYear()}-01-01`;
  const [calendars, exceptions, holidays, members] = await Promise.all([
    supabase
      .from("work_calendars")
      .select("id, name, is_default, week")
      .eq("tenant_id", tenantId)
      .order("name"),
    supabase
      .from("calendar_exceptions")
      .select("id, calendar_id, day, name, hours")
      .eq("tenant_id", tenantId)
      .gte("day", year)
      .order("day"),
    supabase.from("holidays").select("day, name, half_day").gte("day", year).order("day"),
    !panel.permissions.has("employees.view")
      ? []
      : every<Member>((from, to) =>
          supabase
            .from("employees")
            .select("id, first_name, last_name, title, work_calendar_id")
            .eq("tenant_id", tenantId)
            .neq("status", "left")
            .order("first_name")
            .order("id")
            .range(from, to),
        ),
  ]);
  const failed = [calendars, exceptions, holidays].find((r) => r.error);
  if (failed?.error) throw failed.error;
  return {
    calendars: calendars.data as unknown as Calendar[],
    exceptions: exceptions.data as unknown as Exception[],
    holidays: holidays.data ?? [],
    members,
  };
}

function saveError(code?: string) {
  if (code === "23505") return t("Bu ad ya da gün için zaten bir kayıt var.");
  if (code === "42501") return t("Bu işlem için yetkiniz yok.");
  return t("Kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
}

/** /:slug/takvim — working calendars, own days off and Türkiye's public holidays (doc §2.4, PR F2.3b). */
export function CalendarsPage() {
  const panel = usePanel();
  const [data, setData] = useState<CalendarData | null>();
  const reload = useCallback(() => {
    load(panel).then(setData, () => setData(null));
    // revision grows on every access change in the tenant
  }, [panel.tenantId, panel.revision]);
  useEffect(reload, [reload]);
  return <CalendarsView panel={panel} data={data} onChanged={reload} />;
}

export function CalendarsView({
  panel,
  data,
  onChanged,
}: {
  panel: PanelState;
  data: CalendarData | null | undefined;
  onChanged: () => void;
}) {
  const canManage = panel.permissions.has("calendars.manage");
  const showMembers = panel.permissions.has("employees.view");
  const today = isoOf(new Date());
  const thisYear = new Date().getFullYear();
  // Late in December the coming year is the one being planned.
  const [year, setYear] = useState(() => new Date(Date.now() + 30 * 864e5).getFullYear());
  const [openId, setOpenId] = useState<string>();
  const [selected, setSelected] = useState(() => (year === thisYear ? today : `${year}-01-01`));
  const [editing, setEditing] = useState<Calendar | "new">();
  const [adding, setAdding] = useState<string>();
  const [deleting, setDeleting] = useState<Calendar>();
  const [removing, setRemoving] = useState<Exception>();
  const [busy, setBusy] = useState(false);

  const calendars = data?.calendars ?? [];
  const cal =
    calendars.find((c) => c.id === openId) ??
    calendars.find((c) => c.is_default) ??
    calendars[0] ??
    BUILT_IN;
  const holidays = new Map((data?.holidays ?? []).map((h) => [h.day, h]));
  const exceptions = data?.exceptions ?? [];
  const hoursOn = (day: string) =>
    dayHours(cal.week, exceptionFor(exceptions, cal.id, day), holidays.get(day), day);
  const membersOf = (c: Calendar) =>
    (data?.members ?? []).filter((m) =>
      c.is_default
        ? m.work_calendar_id === c.id || !m.work_calendar_id
        : m.work_calendar_id === c.id,
    );

  let workDays = 0;
  let total = 0;
  for (const d = new Date(year, 0, 1, 12); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const hours = workHours(hoursOn(isoOf(d)));
    if (hours) workDays++;
    total += hours;
  }
  const yearHolidays = (data?.holidays ?? []).filter((h) => h.day.startsWith(`${year}-`));
  const next = (data?.holidays ?? []).find((h) => h.day >= today);
  const wait = next && Math.round((at(next.day).getTime() - at(today).getTime()) / 864e5);
  // The add dialog takes any date, so every year that holds a special day stays reachable.
  const years = [
    ...new Set([thisYear, thisYear + 1, ...exceptions.map((x) => Number(x.day.slice(0, 4)))]),
  ].sort();
  const applying = (day: string) => exceptionFor(exceptions, cal.id, day);

  async function removeCalendar() {
    if (!deleting) return;
    setBusy(true);
    const { error } = await supabase.from("work_calendars").delete().eq("id", deleting.id);
    setBusy(false);
    if (error) return toast.error(t("Takvim silinemedi"), { description: saveError(error.code) });
    toast.success(t("Takvim silindi"), { description: deleting.name });
    setDeleting(undefined);
    onChanged();
  }

  async function removeDay() {
    if (!removing) return;
    setBusy(true);
    const { error } = await supabase.from("calendar_exceptions").delete().eq("id", removing.id);
    setBusy(false);
    if (error) return toast.error(t("Gün silinemedi"), { description: saveError(error.code) });
    toast.success(t("Özel gün silindi"), { description: removing.name });
    setRemoving(undefined);
    onChanged();
  }

  async function saveWeek(week: Week) {
    const { error } = await supabase.from("work_calendars").update({ week }).eq("id", cal.id);
    if (error) return void toast.error(t("Kaydedilemedi"), { description: saveError(error.code) });
    toast.success(t("Takvim güncellendi"), { description: cal.name });
    onChanged();
  }

  const selectedRule = applying(selected);

  return (
    <Page
      title={t("Çalışma takvimi")}
      description={t(
        "Onay sürelerinin iş saati olarak sayılması için firmanızın çalışma düzenini ve tatil günlerini buradan belirlersiniz.",
      )}
      actions={
        canManage &&
        data && (
          <>
            <Button variant="secondary" onClick={() => setAdding("")}>
              <PartyPopper />
              {t("Özel gün ekle")}
            </Button>
            <Button onClick={() => setEditing("new")}>
              <Plus />
              {t("Takvim ekle")}
            </Button>
          </>
        )
      }
    >
      {data === null && (
        <Alert title={t("Takvim yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {data === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-x-12 gap-y-4 border-b border-border pb-6">
            <div className="flex items-center gap-4">
              <Illustration name="clear" className="h-20 w-auto" />
              <div>
                <p className="text-sm text-foreground-muted">
                  {!next
                    ? t("Sıradaki tatil")
                    : wait === 0
                      ? t("Bugün tatil")
                      : wait === 1
                        ? t("Yarın tatil")
                        : t("Sıradaki tatil, {count} gün sonra", { count: wait ?? 0 })}
                </p>
                <p className="text-xl font-semibold">
                  {next
                    ? `${next.name}, ${fullFmt.format(at(next.day))}`
                    : t("Kayıtlı resmi tatil yok")}
                </p>
              </div>
            </div>
            {[
              [CalendarDays, workDays, t("iş günü ({year})", { year: String(year) })],
              [Clock, Math.round(total).toLocaleString(dateLocale()), t("çalışma saati")],
              [PartyPopper, yearHolidays.length, t("resmi tatil günü")],
            ].map(([Icon, value, label]) => {
              const I = Icon as typeof Clock;
              return (
                <div key={label as string} className="flex items-center gap-3">
                  <I className="size-5 text-primary" aria-hidden />
                  <p>
                    <span className="block text-xl font-semibold tabular-nums">
                      {value as number}
                    </span>
                    <span className="text-sm text-foreground-muted">{label as string}</span>
                  </p>
                </div>
              );
            })}
          </div>

          <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <nav aria-label={t("Takvimler")} className="lg:border-r lg:border-border lg:pr-4">
              {calendars.length === 0 ? (
                <p className="text-sm text-foreground-muted">
                  {t(
                    "Çalışma günlerinizi ve saatlerinizi ekleyin; yoksa hafta içi 09:00–18:00 varsayılır.",
                  )}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {calendars.map((c) => {
                    const people = membersOf(c);
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          aria-current={c.id === cal.id}
                          onClick={() => setOpenId(c.id)}
                          className={cn(
                            "flex w-full flex-col gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-surface-muted",
                            c.id === cal.id && "bg-primary/10",
                          )}
                        >
                          <span className="font-medium">
                            {c.name}
                            {c.is_default && (
                              <span className="ml-2 text-xs text-foreground-muted">
                                {t("Varsayılan")}
                              </span>
                            )}
                          </span>
                          <span className="flex h-7 items-end gap-1" aria-hidden>
                            {weekToForm(c.week).days.map((d) => {
                              const hours = workHours(c.week[d.d] ?? []);
                              return (
                                <span
                                  key={d.d}
                                  className={cn(
                                    "w-3 rounded-sm",
                                    hours ? "bg-primary/70" : "bg-border",
                                  )}
                                  style={{ height: hours ? Math.min(28, hours * 2.8) : 3 }}
                                />
                              );
                            })}
                          </span>
                          {showMembers && (
                            <span className="flex items-center gap-2 text-xs text-foreground-muted">
                              <AvatarStack
                                people={people.map((m) => ({
                                  id: m.id,
                                  name: `${m.first_name} ${m.last_name}`,
                                }))}
                                max={3}
                              />
                              {t("{count} kişi", { count: people.length })}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </nav>

            <div className="flex min-w-0 flex-col gap-4">
              {canManage && cal.id && (
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 flex-1 text-lg font-semibold">{cal.name}</h2>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(cal)}>
                    <Pencil />
                    {t("Düzenle")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{name} takvimini sil", { name: cal.name })}
                    onClick={() => setDeleting(cal)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
              <div className="flex gap-1" role="group" aria-label={t("Yıl", undefined, "calendar")}>
                {years.map((y) => (
                  <Button
                    key={y}
                    size="sm"
                    variant={y === year ? "secondary" : "ghost"}
                    aria-pressed={y === year}
                    onClick={() => {
                      setYear(y);
                      setSelected(y === thisYear ? today : `${y}-01-01`);
                    }}
                  >
                    {y}
                  </Button>
                ))}
              </div>
              <Tabs defaultValue="year" className="flex min-w-0 flex-col gap-5">
                <TabsList>
                  <TabsTrigger value="year">
                    <CalendarDays />
                    {t("Yıl görünümü")}
                  </TabsTrigger>
                  <TabsTrigger value="week">
                    <Clock />
                    {t("Haftalık düzen")}
                  </TabsTrigger>
                  <TabsTrigger value="days">
                    <PartyPopper />
                    {t("Tatil ve özel günler")}
                  </TabsTrigger>
                  {showMembers && (
                    <TabsTrigger value="members">
                      <Users />
                      {t("Bağlı çalışanlar")}
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="year" className="flex flex-col gap-5">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-muted px-4 py-3">
                    <p className="min-w-52 flex-1">
                      <span className="block font-medium">{fullFmt.format(at(selected))}</span>
                      <span className="text-sm text-foreground-muted">
                        {selectedRule?.name ??
                          holidays.get(selected)?.name ??
                          (hoursOn(selected)
                            .map(([a, b]) => `${a}–${b}`)
                            .join(", ") ||
                            t("Çalışılmıyor"))}
                      </span>
                    </p>
                    {canManage &&
                      (selectedRule ? (
                        <Button variant="ghost" onClick={() => setRemoving(selectedRule)}>
                          <Trash2 />
                          {t("Özel günü sil")}
                        </Button>
                      ) : (
                        <Button variant="secondary" onClick={() => setAdding(selected)}>
                          <Plus />
                          {t("Bu güne özel gün ekle")}
                        </Button>
                      ))}
                  </div>
                  <YearMap
                    year={year}
                    selected={selected}
                    onSelect={setSelected}
                    day={(d) => {
                      const rule = applying(d);
                      const holiday = holidays.get(d);
                      const off = hoursOn(d).length === 0;
                      return {
                        off,
                        special: !!rule,
                        holiday:
                          !rule && holiday ? (holiday.half_day ? "half" : "full") : undefined,
                        label:
                          rule?.name ?? holiday?.name ?? (off ? t("Çalışılmıyor") : t("İş günü")),
                      };
                    }}
                  />
                </TabsContent>

                <TabsContent value="week">
                  {cal.id ? (
                    <WeekEditor
                      key={`${cal.id}${JSON.stringify(cal.week)}`}
                      week={cal.week}
                      canManage={canManage}
                      onSave={saveWeek}
                    />
                  ) : (
                    <p className="text-sm text-foreground-muted">
                      {t("Henüz çalışma takvimi yok")}
                    </p>
                  )}
                </TabsContent>

                <TabsContent value="days">
                  <DayList
                    days={[
                      ...yearHolidays.map((h) => ({
                        key: `h${h.day}`,
                        day: h.day,
                        name: h.name,
                        detail: h.half_day
                          ? `${t("Resmi tatil")} · ${t("Yarım gün")}`
                          : t("Resmi tatil"),
                      })),
                      ...exceptions
                        .filter(
                          (x) =>
                            x.day.startsWith(`${year}-`) &&
                            (x.calendar_id === null || x.calendar_id === cal.id),
                        )
                        .map((x) => ({
                          key: x.id,
                          day: x.day,
                          name: x.name,
                          detail: `${x.calendar_id ? cal.name : t("Tüm takvimler")} · ${
                            x.hours
                              ? x.hours.map(([a, b]) => `${a}–${b}`).join(", ")
                              : t("Kapalı", undefined, "day")
                          }`,
                          onRemove: canManage ? () => setRemoving(x) : undefined,
                        })),
                    ].sort((a, b) => a.day.localeCompare(b.day))}
                  />
                </TabsContent>

                {showMembers && (
                  <TabsContent value="members">
                    <Members key={cal.id} slug={panel.slug} members={membersOf(cal)} />
                  </TabsContent>
                )}
              </Tabs>
            </div>
          </div>
        </>
      )}

      {editing && (
        <CalendarDialog
          calendar={editing === "new" ? undefined : editing}
          first={calendars.length === 0}
          tenantId={panel.tenantId}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            onChanged();
          }}
        />
      )}
      {adding !== undefined && (
        <ExceptionDialog
          calendars={calendars}
          tenantId={panel.tenantId}
          initialDay={adding}
          onClose={() => setAdding(undefined)}
          onSaved={(day) => {
            setYear(Number(day.slice(0, 4)));
            setSelected(day);
            setAdding(undefined);
            onChanged();
          }}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(undefined)}
        title={t("{name} takvimi silinsin mi?", { name: deleting?.name ?? "" })}
        points={[
          t("Bu takvimi kullanan personel varsayılan takvime geçer."),
          t("Takvime bağlı özel günler de silinir."),
        ]}
        confirmLabel={t("Takvimi sil")}
        busy={busy}
        onConfirm={removeCalendar}
      />
      <ConfirmDialog
        icon={<Trash2 />}
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t("Özel gün silinsin mi?")}
        points={[
          removing ? `${removing.name}, ${fullFmt.format(at(removing.day))}` : "",
          ...(removing && !removing.calendar_id ? [t("Bu gün tüm takvimlerden silinir.")] : []),
          t("O gün, resmi tatil ve haftalık düzene göre sayılır."),
        ]}
        confirmLabel={t("Günü sil")}
        busy={busy}
        onConfirm={removeDay}
      />
    </Page>
  );
}

function CalendarDialog({
  calendar,
  first,
  tenantId,
  onClose,
  onSaved,
}: {
  calendar?: Calendar;
  first: boolean;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(calendar?.name ?? "");
  const [form, setForm] = useState(() =>
    weekToForm(
      calendar?.week ?? {
        ...Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["09:00", "18:00"]]])),
      },
    ),
  );
  const [isDefault, setIsDefault] = useState(calendar?.is_default ?? first);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t("Takvime bir ad verin");
    const bad = weekError(form);
    if (bad) e.week = bad;
    if (Object.keys(e).length) return setErrors(e);
    setBusy(true);
    // The unique index allows one default, so the old one is released first.
    if (isDefault && !calendar?.is_default) {
      const r = await supabase
        .from("work_calendars")
        .update({ is_default: false })
        .eq("tenant_id", tenantId)
        .eq("is_default", true);
      if (r.error) {
        setBusy(false);
        return setErrors({ form: saveError(r.error.code) });
      }
    }
    const row = { name: name.trim(), week: formToWeek(form), is_default: isDefault };
    const { error } = calendar
      ? await supabase.from("work_calendars").update(row).eq("id", calendar.id)
      : await supabase.from("work_calendars").insert({ ...row, tenant_id: tenantId });
    setBusy(false);
    if (error) return setErrors({ form: saveError(error.code) });
    toast.success(calendar ? t("Takvim güncellendi") : t("Takvim eklendi"), {
      description: row.name,
    });
    onSaved();
  }

  const setDay = (d: string, patch: Partial<(typeof form.days)[number]>) =>
    setForm({ ...form, days: form.days.map((x) => (x.d === d ? { ...x, ...patch } : x)) });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CalendarDays}
        title={calendar ? t("Takvimi düzenle") : t("Çalışma takvimi ekle")}
        description={t("Hangi günler, hangi saatlerde çalışıldığını seçin.")}
        className="sm:max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="calendar-form" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </>
        }
      >
        <form id="calendar-form" noValidate onSubmit={own(save)} className="flex flex-col gap-5">
          {errors.form && <Alert tone="danger">{errors.form}</Alert>}
          <Field label={t("Takvim adı")} error={errors.name}>
            {(p) => (
              <Input
                {...p}
                value={name}
                placeholder={t("Merkez ofis")}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("Çalışma günleri")}</span>
            <ul className="flex flex-col gap-1.5">
              {form.days.map((x) => (
                <li key={x.d} className="flex items-center gap-3">
                  <label className="flex w-36 items-center gap-2.5 text-sm">
                    <Switch
                      checked={x.on}
                      onCheckedChange={(on) => setDay(x.d, { on })}
                      aria-label={t("{label} çalışılıyor", { label: x.label })}
                    />
                    {x.label}
                  </label>
                  {x.on ? (
                    <span className="flex items-center gap-2 text-sm">
                      <Input
                        type="time"
                        aria-label={t("{label} başlangıç", { label: x.label })}
                        className="h-9 w-28"
                        value={x.from}
                        onChange={(e) => setDay(x.d, { from: e.target.value })}
                      />
                      –
                      <Input
                        type="time"
                        aria-label={t("{label} bitiş", { label: x.label })}
                        className="h-9 w-28"
                        value={x.to}
                        onChange={(e) => setDay(x.d, { to: e.target.value })}
                      />
                    </span>
                  ) : (
                    <span className="text-sm text-foreground-muted">{t("Tatil")}</span>
                  )}
                </li>
              ))}
            </ul>
            {errors.week && (
              <p role="alert" className="text-sm text-danger">
                {errors.week}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("Öğle arası (isteğe bağlı)")}</span>
            <span className="flex items-center gap-2 text-sm">
              <Input
                type="time"
                aria-label={t("Öğle arası başlangıç")}
                className="h-9 w-28"
                value={form.breakFrom}
                onChange={(e) => setForm({ ...form, breakFrom: e.target.value })}
              />
              –
              <Input
                type="time"
                aria-label={t("Öğle arası bitiş")}
                className="h-9 w-28"
                value={form.breakTo}
                onChange={(e) => setForm({ ...form, breakTo: e.target.value })}
              />
            </span>
            <p className="text-sm text-foreground-muted">
              {t("Mola, çalışma saatinden sayılmaz. Molayı kapsamayan kısa günlerde uygulanmaz.")}
            </p>
          </div>
          <label className="flex items-center gap-2.5 text-sm">
            <Switch
              checked={isDefault}
              disabled={calendar?.is_default}
              onCheckedChange={setIsDefault}
            />
            {t("Varsayılan takvim yap")}
          </label>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ExceptionDialog({
  calendars,
  tenantId,
  initialDay,
  onClose,
  onSaved,
}: {
  calendars: Calendar[];
  tenantId: string;
  initialDay: string;
  onClose: () => void;
  onSaved: (day: string) => void;
}) {
  const [day, setDay] = useState(initialDay);
  const [name, setName] = useState("");
  const [scope, setScope] = useState("all");
  const [closed, setClosed] = useState(true);
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("13:00");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const e: Record<string, string> = {};
    if (!day) e.day = t("Tarih seçin");
    if (!name.trim()) e.name = t("Güne bir ad verin");
    if (!closed && !(from && to && from < to)) e.hours = t("Bitiş saati başlangıçtan sonra olmalı");
    if (Object.keys(e).length) return setErrors(e);
    setBusy(true);
    const { error } = await supabase.from("calendar_exceptions").insert({
      tenant_id: tenantId,
      calendar_id: scope === "all" ? null : scope,
      day,
      name: name.trim(),
      hours: closed ? null : [[from, to]],
    });
    setBusy(false);
    if (error) return setErrors({ form: saveError(error.code) });
    toast.success(t("Özel gün eklendi"), { description: name.trim() });
    onSaved(day);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={PartyPopper}
        title={t("Özel gün ekle")}
        description={t("Haftalık düzenden ya da resmi tatilden farklı bir gün.")}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="exception-form" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Ekle")}
            </Button>
          </>
        }
      >
        <form id="exception-form" noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {errors.form && <Alert tone="danger">{errors.form}</Alert>}
          <Field label={t("Tarih")} error={errors.day}>
            {(p) => (
              <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            )}
          </Field>
          <Field label={t("Ad", undefined, "item")} error={errors.name}>
            {(p) => (
              <Input
                {...p}
                value={name}
                placeholder={t("Köprü günü")}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          {calendars.length > 0 && (
            <Field label={t("Geçerli olduğu takvim")}>
              {(p) => (
                <Select value={scope} onValueChange={setScope}>
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tüm takvimler")}</SelectItem>
                    {calendars.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          <label className="flex items-center gap-2.5 text-sm">
            <Switch checked={closed} onCheckedChange={setClosed} />
            {t("Bu gün çalışılmaz")}
          </label>
          {!closed && (
            <Field label={t("Çalışılacak saatler")} error={errors.hours}>
              {() => (
                <span className="flex items-center gap-2 text-sm">
                  <Input
                    type="time"
                    aria-label={t("Başlangıç")}
                    className="w-28"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                  –
                  <Input
                    type="time"
                    aria-label={t("Bitiş")}
                    className="w-28"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </span>
              )}
            </Field>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
