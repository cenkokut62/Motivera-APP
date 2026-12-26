import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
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
  toast,
  Rows,
} from "@motivera/ui";
import { CalendarClock, CalendarDays, PartyPopper, Pencil, Plus, Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { formToWeek, summarize, weekError, weekToForm, type Week } from "./calendar-week";
import { own } from "./payroll-section";

interface Calendar {
  id: string;
  name: string;
  is_default: boolean;
  week: Week;
}
interface Exception {
  id: string;
  calendar_id: string | null;
  day: string;
  name: string;
  hours: [string, string][] | null;
}
interface Holiday {
  day: string;
  name: string;
  half_day: boolean;
}
interface CalendarData {
  calendars: Calendar[];
  exceptions: Exception[];
  holidays: Holiday[];
}

const dayFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  weekday: "long",
});
const fullFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });
const at = (iso: string) => new Date(`${iso}T12:00:00`);

async function load(tenantId: string): Promise<CalendarData> {
  const year = `${new Date().getFullYear()}-01-01`;
  const [calendars, exceptions, holidays] = await Promise.all([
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
  ]);
  const failed = [calendars, exceptions, holidays].find((r) => r.error);
  if (failed?.error) throw failed.error;
  return {
    calendars: calendars.data as unknown as Calendar[],
    exceptions: exceptions.data as unknown as Exception[],
    holidays: holidays.data ?? [],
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
  const canManage = panel.permissions.has("calendars.manage");
  const [data, setData] = useState<CalendarData | null>();
  const reload = useCallback(() => {
    load(panel.tenantId).then(setData, () => setData(null));
  }, [panel.tenantId]);
  useEffect(reload, [reload]);

  return (
    <Page
      title={t("Çalışma takvimi")}
      description={t(
        "Onay sürelerinin iş saati olarak sayılması için firmanızın çalışma düzenini ve tatil günlerini buradan belirlersiniz.",
      )}
    >
      {data === null && (
        <Alert title={t("Takvim yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {data === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {data && (
        <Tabs defaultValue="calendars" className="flex flex-col gap-4">
          <TabsList>
            <TabsTrigger value="calendars">{t("Çalışma düzeni")}</TabsTrigger>
            <TabsTrigger value="exceptions">{t("Özel günler")}</TabsTrigger>
            <TabsTrigger value="holidays">{t("Resmi tatiller")}</TabsTrigger>
          </TabsList>
          <TabsContent value="calendars">
            <Calendars
              data={data}
              canManage={canManage}
              tenantId={panel.tenantId}
              onChanged={reload}
            />
          </TabsContent>
          <TabsContent value="exceptions">
            <Exceptions
              data={data}
              canManage={canManage}
              tenantId={panel.tenantId}
              onChanged={reload}
            />
          </TabsContent>
          <TabsContent value="holidays">
            <Holidays holidays={data.holidays} />
          </TabsContent>
        </Tabs>
      )}
    </Page>
  );
}

interface Section {
  data: CalendarData;
  canManage: boolean;
  tenantId: string;
  onChanged: () => void;
}

function Calendars({ data, canManage, tenantId, onChanged }: Section) {
  const [editing, setEditing] = useState<Calendar | "new">();
  const [deleting, setDeleting] = useState<Calendar>();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    const { error } = await supabase.from("work_calendars").delete().eq("id", deleting.id);
    setBusy(false);
    if (error) return toast.error(t("Takvim silinemedi"), { description: saveError(error.code) });
    toast.success(t("Takvim silindi"), { description: deleting.name });
    setDeleting(undefined);
    onChanged();
  }

  return (
    <Block
      title={t("Çalışma düzeni")}
      icon={CalendarDays}
      note={t(
        "Personel kartında takvim seçilmediyse varsayılan takvim geçerlidir. Hiç takvim yoksa hafta içi 09:00–18:00 kabul edilir.",
      )}
      action={
        canManage &&
        data.calendars.length > 0 && (
          <Button variant="secondary" onClick={() => setEditing("new")}>
            <Plus />
            {t("Takvim ekle")}
          </Button>
        )
      }
    >
      {data.calendars.length === 0 && (
        <EmptyState
          illustration="inbox"
          title={t("Henüz çalışma takvimi yok")}
          description={t(
            "Çalışma günlerinizi ve saatlerinizi ekleyin; yoksa hafta içi 09:00–18:00 varsayılır.",
          )}
          action={
            canManage ? (
              <Button onClick={() => setEditing("new")}>
                <Plus />
                {t("Takvim ekle")}
              </Button>
            ) : undefined
          }
        />
      )}
      {data.calendars.length > 0 && (
        <Rows>
          {data.calendars.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2.5 py-2.5">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {c.name}
                  {c.is_default && <Badge tone="accent">{t("Varsayılan")}</Badge>}
                </span>
                <span className="text-sm text-foreground-muted">{summarize(c.week)}</span>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>
                    <Pencil />
                    {t("Düzenle")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{name} takvimini sil", { name: c.name })}
                    onClick={() => setDeleting(c)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </Rows>
      )}
      {editing && (
        <CalendarDialog
          calendar={editing === "new" ? undefined : editing}
          first={data.calendars.length === 0}
          tenantId={tenantId}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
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
        onConfirm={remove}
      />
    </Block>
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

function Exceptions({ data, canManage, tenantId, onChanged }: Section) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Exception>();
  const [busy, setBusy] = useState(false);
  const names = new Map(data.calendars.map((c) => [c.id, c.name]));

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    const { error } = await supabase.from("calendar_exceptions").delete().eq("id", deleting.id);
    setBusy(false);
    if (error) return toast.error(t("Gün silinemedi"), { description: saveError(error.code) });
    toast.success(t("Özel gün silindi"), { description: deleting.name });
    setDeleting(undefined);
    onChanged();
  }

  return (
    <Block
      title={t("Özel günler")}
      icon={CalendarClock}
      note={t(
        "Resmi tatile eklemek istediğiniz köprü günü, şirket yıl dönümü ya da tatil gününde çalışma gibi farklı günleri burada belirtin. Takvime özel kayıt, tüm takvimlere yazılanı geçersiz kılar.",
      )}
      action={
        canManage && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus />
            {t("Özel gün ekle")}
          </Button>
        )
      }
    >
      {data.exceptions.length === 0 ? (
        <EmptyState
          illustration="inbox"
          title={t("Özel gün yok")}
          description={t(
            "Resmi tatiller kendiliğinden geçerlidir; yalnızca farklı bir günü eklemeniz yeterli.",
          )}
        />
      ) : (
        <Rows>
          {data.exceptions.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2.5 py-2.5">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium">{x.name}</span>
                <span className="text-sm text-foreground-muted">
                  {dayFmt.format(at(x.day))} ·{" "}
                  {x.calendar_id ? names.get(x.calendar_id) : t("Tüm takvimler")}
                </span>
              </div>
              <Badge tone={x.hours ? "accent" : "neutral"}>
                {x.hours
                  ? x.hours.map(([a, b]) => `${a}–${b}`).join(", ")
                  : t("Kapalı", undefined, "day")}
              </Badge>
              {canManage && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("{name} gününü sil", { name: x.name })}
                  onClick={() => setDeleting(x)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </Rows>
      )}
      {adding && (
        <ExceptionDialog
          calendars={data.calendars}
          tenantId={tenantId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(undefined)}
        title={t("Özel gün silinsin mi?")}
        points={[t("O gün için çalışma düzeni, takvimin haftalık düzenine döner.")]}
        confirmLabel={t("Günü sil")}
        busy={busy}
        onConfirm={remove}
      />
    </Block>
  );
}

function ExceptionDialog({
  calendars,
  tenantId,
  onClose,
  onSaved,
}: {
  calendars: Calendar[];
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [day, setDay] = useState("");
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
    onSaved();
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

function Holidays({ holidays }: { holidays: Holiday[] }) {
  return (
    <Block
      title={t("Resmi tatiller")}
      icon={PartyPopper}
      note={t(
        "Türkiye resmi tatillerini Motivera tutar; tüm firmalar için kendiliğinden geçerlidir. Arife günlerinde çalışma 13:00'te biter.",
      )}
    >
      {holidays.length === 0 ? (
        <EmptyState illustration="inbox" title={t("Kayıtlı resmi tatil yok")} description="" />
      ) : (
        <Rows>
          {holidays.map((h) => (
            <li key={h.day} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2.5 py-2.5">
              <span className="min-w-0 flex-1 font-medium">{h.name}</span>
              <span className="text-sm text-foreground-muted">{fullFmt.format(at(h.day))}</span>
              {h.half_day && <Badge tone="warning">{t("Yarım gün")}</Badge>}
            </li>
          ))}
        </Rows>
      )}
    </Block>
  );
}
