import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  Field,
  Illustration,
  Input,
  SearchSelect,
  cn,
  toast,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ABSENCE_KINDS, type AbsenceKind } from "./absence-kinds";
import {
  type Hours,
  clock,
  isoDay,
  lasts,
  lostMinutes,
  timeFor,
  toMinutes,
} from "./leave-calendar";

interface Person {
  id: string;
  first_name: string;
  last_name: string;
  positions: { departments: { name: string } | null } | null;
}
interface Shift {
  calendar: string | null;
  hours: Hours;
}
const DEFAULT_AT: Record<AbsenceKind, string> = { no_show: "", late: "09:30", left_early: "17:00" };

/** HR writes down an absence; late arrivals and early leaves are measured against the person's shift. */
export function AbsenceDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const panel = usePanel();
  const [list, setList] = useState<Person[]>([]);
  const [who, setWho] = useState("");
  const [kind, setKind] = useState<AbsenceKind>("no_show");
  const [date, setDate] = useState(() => isoDay(new Date()));
  const [ends, setEnds] = useState("");
  const [at, setAt] = useState("");
  /** undefined: not read yet; null: could not be read. */
  const [shift, setShift] = useState<Shift | null>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void supabase
      .from("employees")
      .select("id, first_name, last_name, positions(departments(name))")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .returns<Person[]>()
      .then(({ data }) => setList(data ?? []));
  }, [open, panel.tenantId]);

  useEffect(() => {
    setShift(undefined);
    if (!open || !who || !date) return;
    let off = false;
    supabase.rpc("employee_shift", { p_employee_id: who, p_day: date }).then(({ data, error }) => {
      if (!off) setShift(error ? null : ((data as Shift[] | null)?.[0] ?? null));
    });
    return () => {
      off = true;
    };
  }, [open, who, date]);

  const late = kind === "late";
  const timed = kind !== "no_show";
  const hours = shift?.hours ?? [];
  const gone = timed && at ? lostMinutes(hours, late, toMinutes(at)) : 0;
  // A range may start on a day off; the server counts its working days.
  const offDay = !!shift && hours.length === 0 && (timed || !ends || ends === date);

  async function add() {
    setBusy(true);
    const { error } = await supabase.from("absences").insert({
      tenant_id: panel.tenantId,
      employee_id: who,
      kind,
      on_date: date,
      ends_on: !timed && ends ? ends : date,
      ...(timed && { at_time: at }),
    });
    setBusy(false);
    if (error)
      return toast.error(
        error.code === "23505"
          ? t("Bu gün için aynı kayıt var")
          : t("Kaydedilemedi. Tarihleri denetleyin."),
      );
    toast.success(t("Devamsızlık kaydedildi"));
    setWho("");
    setEnds("");
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t("Devamsızlık ekle")}
        aria-describedby={undefined}
        aside={
          <>
            <Illustration name="day" />
            <p className="text-sm text-foreground-muted">
              {t(
                "Süre, kişinin çalışma takvimindeki vardiyaya göre hesaplanır ve personel kartına işlenir.",
              )}
            </p>
          </>
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label={t("Çalışan")}>
            {(p) => (
              <SearchSelect
                id={p.id}
                label={t("Çalışan")}
                searchPlaceholder={t("Ad ya da birim ara")}
                value={who}
                onChange={setWho}
                options={list.map((e) => {
                  const name = `${e.first_name} ${e.last_name}`;
                  return {
                    value: e.id,
                    label: name,
                    detail: e.positions?.departments?.name,
                    icon: <Avatar name={name} id={e.id} size={20} />,
                  };
                })}
              />
            )}
          </Field>
          <div
            className="flex gap-1 rounded-control bg-card p-1"
            role="group"
            aria-label={t("Tür")}
          >
            {(Object.keys(ABSENCE_KINDS) as AbsenceKind[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  setAt(DEFAULT_AT[k]);
                }}
                className={cn(
                  "flex-1 rounded-control px-3 py-1.5 text-sm font-medium",
                  kind === k && "bg-background shadow-(--shadow-control)",
                )}
              >
                {ABSENCE_KINDS[k]}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Tarih")}>
              {(p) => (
                <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              )}
            </Field>
            {!timed && (
              <Field label={t("Bitiş (isteğe bağlı)")}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    min={date}
                    value={ends}
                    onChange={(e) => setEnds(e.target.value)}
                  />
                )}
              </Field>
            )}
          </div>
          {who && shift !== undefined && (
            <p
              className={cn(
                "rounded-control px-3 py-2 text-sm",
                !shift || offDay ? "bg-warning/10" : "bg-card",
              )}
            >
              {!shift
                ? t("Vardiya okunamadı.")
                : offDay
                  ? t("Bu kişinin takviminde seçtiğiniz gün çalışma günü değil.")
                  : t("Vardiya: {hours} ({calendar})", {
                      hours: hours.map(([a, b]) => `${a}–${b}`).join(", ") || "–",
                      calendar: shift.calendar ?? t("Varsayılan takvim"),
                    })}
            </p>
          )}
          {timed && hours.length > 0 && (
            <>
              <div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-3">
                <Field label={late ? t("Geldiği saat") : t("Çıktığı saat")}>
                  {(p) => (
                    <Input {...p} type="time" value={at} onChange={(e) => setAt(e.target.value)} />
                  )}
                </Field>
                {(["h", "m"] as const).map((unit) => (
                  <Field key={unit} label={unit === "h" ? t("Kaç saat") : t("Kaç dakika")}>
                    {(p) => (
                      <Input
                        {...p}
                        type="number"
                        min={0}
                        max={unit === "h" ? 23 : 59}
                        value={unit === "h" ? Math.floor(gone / 60) : gone % 60}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          const total =
                            unit === "h" ? v * 60 + (gone % 60) : gone - (gone % 60) + v;
                          setAt(clock(timeFor(hours, late, total)));
                        }}
                      />
                    )}
                  </Field>
                ))}
              </div>
              <p className="text-sm font-medium" aria-live="polite">
                {late
                  ? t("{time} geç geldi.", { time: lasts(gone) })
                  : t("{time} erken çıktı.", { time: lasts(gone) })}
              </p>
            </>
          )}
          <Button
            type="submit"
            className="self-end"
            disabled={busy || !who || !date || !shift || offDay || (timed && gone === 0)}
          >
            {t("Kaydet")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
