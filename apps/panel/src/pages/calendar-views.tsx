import { dateLocale, t } from "@motivera/ui/i18n";
import { Avatar, Button, Input, Switch, cn } from "@motivera/ui";
import { Trash2 } from "@motivera/ui/icons";
import { useState } from "react";
import { Link } from "react-router";
import { formToWeek, weekError, weekToForm, type Week, type WeekForm } from "./calendar-week";

const monthFmt = new Intl.DateTimeFormat(dateLocale(), { month: "long" });
const shortMonthFmt = new Intl.DateTimeFormat(dateLocale(), { month: "short" });
const dayFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  weekday: "long",
});

export interface Member {
  id: string;
  first_name: string;
  last_name: string;
  title: string | null;
  work_calendar_id: string | null;
}

interface DayMark {
  off: boolean;
  special: boolean;
  holiday?: "full" | "half";
  label: string;
}

export function YearMap({
  year,
  selected,
  onSelect,
  day,
}: {
  year: number;
  selected: string;
  onSelect: (day: string) => void;
  day: (iso: string) => DayMark;
}) {
  return (
    <>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, m) => {
          const first = new Date(year, m, 1, 12);
          return (
            <div key={m}>
              <h3 className="mb-2 text-sm font-semibold">{monthFmt.format(first)}</h3>
              <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
                {Array.from({ length: (first.getDay() + 6) % 7 }, (_, i) => (
                  <span key={`l${i}`} />
                ))}
                {Array.from({ length: new Date(year, m + 1, 0).getDate() }, (_, i) => {
                  const iso = `${year}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
                  const mark = day(iso);
                  const name = `${dayFmt.format(new Date(year, m, i + 1, 12))}, ${mark.label}`;
                  return (
                    <button
                      key={iso}
                      type="button"
                      title={name}
                      aria-label={name}
                      aria-pressed={selected === iso}
                      onClick={() => onSelect(iso)}
                      className={cn(
                        "h-7 rounded-md transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary",
                        mark.off && "text-foreground-muted opacity-60",
                        mark.holiday === "full" &&
                          "bg-primary font-semibold text-primary-foreground opacity-100 hover:bg-primary",
                        mark.holiday === "half" &&
                          "bg-primary/20 font-semibold text-foreground opacity-100",
                        mark.special && "font-semibold opacity-100 ring-2 ring-warning ring-inset",
                        selected === iso && "outline-2 outline-foreground",
                      )}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-4 text-xs text-foreground-muted">
        {[
          ["bg-primary", t("Resmi tatil")],
          ["bg-primary/20", t("Yarım gün")],
          ["ring-2 ring-warning ring-inset", t("Firmaya özel gün")],
        ].map(([cls, label]) => (
          <li key={label} className="flex items-center gap-2">
            <span className={cn("size-3.5 rounded-sm", cls)} />
            {label}
          </li>
        ))}
      </ul>
    </>
  );
}

const FROM = 6 * 60;
const TO = 22 * 60;
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const pct = (s: string) =>
  `${((Math.min(TO, Math.max(FROM, minutes(s))) - FROM) / (TO - FROM)) * 100}%`;
const bar = (a: string, b: string) => ({ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` });

/** The week as bars, edited in place. */
export function WeekEditor({
  week,
  canManage,
  onSave,
}: {
  week: Week;
  canManage: boolean;
  onSave: (week: Week) => Promise<void>;
}) {
  const [form, setForm] = useState<WeekForm>(() => weekToForm(week));
  const [busy, setBusy] = useState(false);
  const error = weekError(form);
  const dirty = JSON.stringify(formToWeek(form)) !== JSON.stringify(formToWeek(weekToForm(week)));
  const setDay = (d: string, patch: Partial<WeekForm["days"][number]>) =>
    setForm({ ...form, days: form.days.map((x) => (x.d === d ? { ...x, ...patch } : x)) });

  return (
    <div className="flex flex-col gap-1">
      {form.days.map((x) => (
        <div key={x.d} className="flex flex-wrap items-center gap-3 py-1.5">
          <label className="flex w-32 items-center gap-2.5 text-sm font-medium">
            <Switch
              checked={x.on}
              disabled={!canManage}
              onCheckedChange={(on) => setDay(x.d, { on })}
              aria-label={t("{label} çalışılıyor", { label: x.label })}
            />
            {x.label}
          </label>
          <div
            className="relative h-7 min-w-40 flex-1 overflow-hidden rounded-md bg-surface-muted"
            aria-hidden
          >
            {x.on && x.from < x.to && (
              <span
                className="absolute inset-y-0 rounded-md bg-primary/80 transition-all motion-reduce:transition-none"
                style={bar(x.from, x.to)}
              />
            )}
            {x.on && form.breakFrom && x.from < form.breakFrom && form.breakTo < x.to && (
              <span
                className="absolute inset-y-0 bg-surface-muted"
                style={bar(form.breakFrom, form.breakTo)}
              />
            )}
          </div>
          {x.on ? (
            <span className="flex w-60 items-center gap-1.5">
              <Input
                type="time"
                className="h-8 w-28"
                disabled={!canManage}
                aria-label={t("{label} başlangıç", { label: x.label })}
                value={x.from}
                onChange={(e) => setDay(x.d, { from: e.target.value })}
              />
              <Input
                type="time"
                className="h-8 w-28"
                disabled={!canManage}
                aria-label={t("{label} bitiş", { label: x.label })}
                value={x.to}
                onChange={(e) => setDay(x.d, { to: e.target.value })}
              />
            </span>
          ) : (
            <span className="w-60 text-sm text-foreground-muted">{t("Tatil")}</span>
          )}
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{t("Öğle arası (isteğe bağlı)")}</span>
        <Input
          type="time"
          className="h-8 w-28"
          disabled={!canManage}
          aria-label={t("Öğle arası başlangıç")}
          value={form.breakFrom}
          onChange={(e) => setForm({ ...form, breakFrom: e.target.value })}
        />
        <Input
          type="time"
          className="h-8 w-28"
          disabled={!canManage}
          aria-label={t("Öğle arası bitiş")}
          value={form.breakTo}
          onChange={(e) => setForm({ ...form, breakTo: e.target.value })}
        />
      </div>
      <p className="text-sm text-foreground-muted">
        {t("Mola, çalışma saatinden sayılmaz. Molayı kapsamayan kısa günlerde uygulanmaz.")}
      </p>
      {dirty && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            disabled={busy || !!error}
            onClick={async () => {
              setBusy(true);
              await onSave(formToWeek(form));
              setBusy(false);
            }}
          >
            {busy ? t("Kaydediliyor…") : t("Kaydet")}
          </Button>
          <Button variant="secondary" onClick={() => setForm(weekToForm(week))}>
            {t("Vazgeç")}
          </Button>
          {error && (
            <span role="alert" className="text-sm text-danger">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function DayList({
  days,
}: {
  days: { key: string; day: string; name: string; detail: string; onRemove?: () => void }[];
}) {
  if (!days.length)
    return <p className="text-sm text-foreground-muted">{t("Kayıtlı resmi tatil yok")}</p>;
  return (
    <ul className="flex flex-col">
      {days.map((x) => {
        const date = new Date(`${x.day}T12:00:00`);
        return (
          <li key={x.key} className="flex items-center gap-4 border-b border-border py-2.5">
            <span className="w-12 text-center">
              <span className="block text-lg font-semibold tabular-nums">{date.getDate()}</span>
              <span className="text-xs text-foreground-muted">{shortMonthFmt.format(date)}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{x.name}</span>
              <span className="text-sm text-foreground-muted">{x.detail}</span>
            </span>
            {x.onRemove && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("{name} gününü sil", { name: x.name })}
                onClick={x.onRemove}
              >
                <Trash2 />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const PAGE = 20;

export function Members({ slug, members }: { slug: string; members: Member[] }) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const q = query.trim().toLocaleLowerCase("tr");
  const found = members.filter((m) =>
    `${m.first_name} ${m.last_name} ${m.title ?? ""}`.toLocaleLowerCase("tr").includes(q),
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-foreground-muted">
        {t("Bir çalışanın takvimi personel kartından seçilir.")}
      </p>
      <Input
        aria-label={t("Çalışan ara")}
        placeholder={t("Çalışan ara")}
        className="max-w-sm"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setShown(PAGE);
        }}
      />
      {!found.length && (
        <p className="text-sm text-foreground-muted">{t("Bu takvimde çalışan yok.")}</p>
      )}
      <ul className="flex flex-col">
        {found.slice(0, shown).map((m) => (
          <li key={m.id} className="border-b border-border">
            <Link
              to={`/${slug}/personel/${m.id}`}
              className="flex items-center gap-3 rounded-md px-1 py-2.5 hover:bg-surface-muted"
            >
              <Avatar name={`${m.first_name} ${m.last_name}`} id={m.id} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {m.first_name} {m.last_name}
                </span>
                {m.title && <span className="text-sm text-foreground-muted">{m.title}</span>}
              </span>
              {!m.work_calendar_id && (
                <span className="text-xs text-foreground-muted">{t("Varsayılan")}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {found.length > shown && (
        <Button variant="secondary" className="self-start" onClick={() => setShown(shown + PAGE)}>
          {t("Daha fazla göster")}
        </Button>
      )}
    </div>
  );
}
