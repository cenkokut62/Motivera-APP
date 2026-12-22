import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { PERIOD_LABEL, type Period } from "./report-period";

export type Schedule = "weekly" | "monthly";

export interface SavedReport {
  id: string;
  report: string;
  name: string;
  department: string;
  person: string;
  period: Period | null;
  from_on: string | null;
  to_on: string | null;
  schedule: Schedule | null;
}
export type ReportView = Omit<SavedReport, "id" | "name" | "schedule">;

export const SAVED_COLUMNS =
  "id, report, name, department, person, period, from_on, to_on, schedule";

const NONE = "none";
const SCHEDULE_LABEL: Record<string, string> = {
  [NONE]: "Hatırlatma yok",
  weekly: "Her pazartesi",
  monthly: "Her ayın 1'i",
};
const day = (v: string) => new Intl.DateTimeFormat("tr-TR").format(new Date(`${v}T00:00:00`));

/** Department, person and period of a view in one line. */
function filterText(v: ReportView): string {
  const period =
    v.period === "custom" && v.from_on && v.to_on
      ? `${day(v.from_on)} – ${day(v.to_on)}`
      : v.period && PERIOD_LABEL[v.period];
  return [period, v.department, v.person && `“${v.person}”`].filter(Boolean).join(" · ");
}

function ScheduleSelect({
  value,
  onChange,
  ...props
}: {
  value: Schedule | null;
  onChange: (s: Schedule | null) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  return (
    <Select
      value={value ?? NONE}
      disabled={props.disabled}
      onValueChange={(v) => onChange(v === NONE ? null : (v as Schedule))}
    >
      <SelectTrigger {...props}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(SCHEDULE_LABEL).map(([k, label]) => (
          <SelectItem key={k} value={k}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SaveReportDialog({
  title,
  view,
  onClose,
}: {
  title: string;
  view: ReportView;
  onClose: (saved: boolean) => void;
}) {
  const panel = usePanel();
  const filters = filterText(view);
  const [name, setName] = useState(title);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [busy, setBusy] = useState(false);
  const fixed = view.period === "custom";

  async function save() {
    setBusy(true);
    const { error } = await supabase
      .from("saved_reports")
      .insert({ ...view, tenant_id: panel.tenantId, name: name.trim(), schedule });
    setBusy(false);
    if (error) return toast.error(error.code === "22023" ? error.message : "Rapor kaydedilemedi");
    toast.success("Rapor kaydedildi");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        title="Raporu kaydet"
        description={filters ? `${title}: ${filters}` : title}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button type="submit" form="save-report" disabled={busy || name.trim() === ""}>
              Kaydet
            </Button>
          </>
        }
      >
        <form
          id="save-report"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Adı" hint="Yalnızca siz görürsünüz.">
            {(p) => (
              <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Field
            label="Hatırlatma"
            hint={
              fixed
                ? "Sabit tarihli rapora hatırlatma konmaz. Dönem olarak örneğin “Geçen ay” seçin."
                : "Saat 09.00'da bildirim ve e-posta gelir. E-postada dosya yoktur, raporu panelde açan bağlantı vardır."
            }
          >
            {(p) => (
              <ScheduleSelect {...p} value={schedule} disabled={fixed} onChange={setSchedule} />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SavedReports({
  items,
  titleOf,
  onOpen,
  onChanged,
}: {
  items: SavedReport[];
  titleOf: (report: string) => string;
  onOpen: (r: SavedReport) => void;
  onChanged: () => void;
}) {
  const [removing, setRemoving] = useState<SavedReport | null>(null);

  async function reschedule(r: SavedReport, schedule: Schedule | null) {
    const { error } = await supabase.from("saved_reports").update({ schedule }).eq("id", r.id);
    if (error) return toast.error("Hatırlatma değiştirilemedi");
    onChanged();
  }
  async function remove(r: SavedReport) {
    setRemoving(null);
    const { error } = await supabase.from("saved_reports").delete().eq("id", r.id);
    if (error) return toast.error("Rapor silinemedi");
    onChanged();
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-heading text-base font-semibold">Kayıtlı raporlarım</h2>
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="flex min-w-0 flex-1 basis-56 flex-col">
              <span className="text-sm font-medium break-words">{r.name}</span>
              <span className="text-xs text-foreground-muted">
                {[titleOf(r.report), filterText(r)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="w-44">
              <ScheduleSelect
                aria-label={`${r.name}: hatırlatma`}
                value={r.schedule}
                disabled={r.period === "custom"}
                onChange={(s) => void reschedule(r, s)}
              />
            </span>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${r.name}: aç`}
              onClick={() => onOpen(r)}
            >
              Aç
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`${r.name}: sil`}
              onClick={() => setRemoving(r)}
            >
              Sil
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Kayıtlı rapor silinsin mi?"
        description={removing?.name}
        points={["Hatırlatması durur.", "Raporun kendisi ve verileri silinmez."]}
        confirmLabel="Raporu sil"
        tone="danger"
        onConfirm={() => removing && void remove(removing)}
      />
    </section>
  );
}
