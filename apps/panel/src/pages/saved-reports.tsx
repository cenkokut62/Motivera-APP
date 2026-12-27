import { dateLocale, t } from "@motivera/ui/i18n";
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
import { ChartColumn, Trash2 } from "@motivera/ui/icons";
import { useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { REPORTS } from "./report-defs";
import { chosenText } from "./report-filters";
import { PERIOD_LABEL, type Period } from "./report-period";
import { Person } from "./report-people";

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
  owner_id: string;
  shared: boolean;
  view: {
    filters?: Record<string, string[]>;
    columns?: string[];
    sort?: { id: string; desc: boolean }[];
  };
}
export interface People {
  byNo: Map<string, string>;
  byName: Map<string, string>;
  byUser: Map<string, { id: string; name: string }>;
}
export type ReportView = Omit<SavedReport, "id" | "name" | "schedule" | "owner_id" | "shared">;

export const SAVED_COLUMNS =
  "id, report, name, department, person, period, from_on, to_on, schedule, owner_id, shared, view";

const NONE = "none";
const SCHEDULE_LABEL: Record<string, string> = {
  [NONE]: t("Hatırlatma yok"),
  weekly: t("Her pazartesi"),
  monthly: t("Her ayın 1'i"),
};
const day = (v: string) => new Intl.DateTimeFormat(dateLocale()).format(new Date(`${v}T00:00:00`));

/** Period, filters and searched text of a saved report in one line. */
function filterText(v: SavedReport): string {
  const period =
    v.period === "custom" && v.from_on && v.to_on
      ? `${day(v.from_on)} – ${day(v.to_on)}`
      : v.period && PERIOD_LABEL[v.period];
  const columns = REPORTS.find((r) => r.id === v.report)?.columns ?? [];
  return [
    period,
    v.department,
    chosenText(columns, v.view?.filters ?? {}),
    v.person && `“${v.person}”`,
  ]
    .filter(Boolean)
    .join(" · ");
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
  summary,
  onClose,
}: {
  title: string;
  view: ReportView;
  summary: string;
  onClose: (saved: boolean) => void;
}) {
  const panel = usePanel();
  const [name, setName] = useState(title);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState(false);
  const fixed = view.period === "custom";

  async function save() {
    setBusy(true);
    const { error } = await supabase
      .from("saved_reports")
      .insert({ ...view, tenant_id: panel.tenantId, name: name.trim(), schedule, shared });
    setBusy(false);
    if (error)
      return toast.error(error.code === "22023" ? error.message : t("Rapor kaydedilemedi"));
    toast.success(t("Rapor kaydedildi"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={ChartColumn}
        title={t("Raporu kaydet")}
        description={t("Filtreler, görünen sütunlar ve sıralama birlikte saklanır. {what}", {
          what: summary ? `${title}: ${summary}` : title,
        })}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="save-report" disabled={busy || name.trim() === ""}>
              {t("Kaydet")}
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
          <Field label={t("Adı")}>
            {(p) => (
              <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={shared}
              onChange={(e) => setShared(e.target.checked)}
            />
            <span>
              {t("Panel yetkililerine açık olsun")}
              <span className="block text-xs text-foreground-muted">
                {t("Herkes yalnızca kendi yetkisinin izin verdiği satırları görür.")}
              </span>
            </span>
          </label>
          <Field
            label={t("Hatırlatma")}
            hint={
              fixed
                ? t(
                    "Sabit tarihli rapora hatırlatma konmaz. Dönem olarak örneğin “Geçen ay” seçin.",
                  )
                : t(
                    "Saat 09.00'da bildirim ve e-posta gelir. E-postada dosya yoktur, raporu panelde açan bağlantı vardır.",
                  )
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
  people,
  titleOf,
  onOpen,
  onChanged,
}: {
  items: SavedReport[];
  people: People;
  titleOf: (report: string) => string;
  onOpen: (r: SavedReport) => void;
  onChanged: () => void;
}) {
  const panel = usePanel();
  const [removing, setRemoving] = useState<SavedReport | null>(null);

  async function reschedule(r: SavedReport, schedule: Schedule | null) {
    const { error } = await supabase.from("saved_reports").update({ schedule }).eq("id", r.id);
    if (error) return toast.error(t("Hatırlatma değiştirilemedi"));
    onChanged();
  }
  async function remove(r: SavedReport) {
    setRemoving(null);
    const { error } = await supabase.from("saved_reports").delete().eq("id", r.id);
    if (error) return toast.error(t("Rapor silinemedi"));
    onChanged();
  }

  return (
    <>
      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          {t("Kayıtlı rapor yok. Bir raporu süzüp “Kaydet” deyin.")}
        </p>
      ) : (
        <ul
          aria-label={t("Kayıtlı raporlar")}
          className="divide-y divide-border border-y border-border"
        >
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
              <span className="min-w-56 flex-1">
                <span className="block text-sm font-medium">{r.name}</span>
                <span className="block text-xs text-foreground-muted">
                  {[titleOf(r.report), filterText(r), r.shared && t("Paylaşılan")]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {people.byUser.get(r.owner_id) && (
                <span className="text-sm">
                  <Person {...people.byUser.get(r.owner_id)!} />
                </span>
              )}
              <span className={r.owner_id === panel.userId ? "w-44" : "hidden"}>
                <ScheduleSelect
                  aria-label={t("{name}: hatırlatma", { name: r.name })}
                  value={r.schedule}
                  disabled={r.period === "custom"}
                  onChange={(s) => void reschedule(r, s)}
                />
              </span>
              <Button
                size="sm"
                variant="secondary"
                aria-label={t("{name}: aç", { name: r.name })}
                onClick={() => onOpen(r)}
              >
                {t("Aç")}
              </Button>
              {r.owner_id === panel.userId && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("{name}: sil", { name: r.name })}
                  onClick={() => setRemoving(r)}
                >
                  {t("Sil")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t("Kayıtlı rapor silinsin mi?")}
        description={removing?.name}
        points={[t("Hatırlatması durur."), t("Raporun kendisi ve verileri silinmez.")]}
        confirmLabel={t("Raporu sil")}
        tone="danger"
        onConfirm={() => removing && void remove(removing)}
      />
    </>
  );
}
