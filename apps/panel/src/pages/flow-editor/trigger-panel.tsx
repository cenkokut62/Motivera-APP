import { dateLocale, t } from "@motivera/ui/i18n";
import { Alert, Button, Field, Input, SearchSelect, Switch, toast } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { Pick, Segment } from "./controls";
import { DATE_FIELDS, type FlowDef, TRIGGER_LABEL, type Trigger, withTrigger } from "./flow-model";

const STATUSES: [string, string][] = [
  ["on_leave", t("İzinde")],
  ["leaving", t("Ayrılacak")],
  ["left", t("Ayrıldı")],
  ["active", t("Aktif")],
];

const RUN_LABEL: Record<string, string> = {
  running: t("Sürüyor"),
  waiting: t("Bekliyor"),
  completed: t("Bitti"),
  failed: t("Durdu"),
  cancelled: t("İptal"),
};

interface Run {
  id: string;
  status: string;
  started_at: string;
  employees: { first_name: string; last_name: string } | null;
}

/** "Bu akış ne zaman başlar?" and, for flows nobody requests, the switch, the manual start and the last runs. */
export function TriggerPanel({
  flowId,
  def,
  onDef,
  people,
  published,
  canEdit,
}: {
  flowId: string;
  def: FlowDef;
  onDef: (def: FlowDef) => void;
  people: { id: string; name: string }[];
  /** The trigger kind of the published version, if there is one. */
  published: string | null;
  canEdit: boolean;
}) {
  const panel = usePanel();
  const trigger = def.trigger;
  const kind = trigger?.kind ?? "form";
  const [enabled, setEnabled] = useState<boolean>();
  const [runs, setRuns] = useState<Run[]>([]);
  const [person, setPerson] = useState("");
  // What is typed, so that clearing the box does not lose "before" or "after".
  const [daysText, setDaysText] = useState<string>();
  const [broken, setBroken] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [flow, list] = await Promise.all([
      supabase.from("flows").select("enabled").eq("id", flowId).single(),
      supabase
        .from("flow_runs")
        .select(
          "id, status, started_at, employees!flow_runs_subject_employee_id_tenant_id_fkey(first_name, last_name), flow_versions!inner(flow_id)",
        )
        .eq("tenant_id", panel.tenantId)
        .eq("flow_versions.flow_id", flowId)
        .neq("trigger", "form")
        .order("started_at", { ascending: false })
        .limit(5),
    ]);
    setBroken(!!(flow.error || list.error));
    setEnabled(flow.data?.enabled);
    setRuns((list.data ?? []) as unknown as Run[]);
  }, [flowId, panel.tenantId]);
  useEffect(() => void load(), [load]);

  async function toggle(on: boolean) {
    setEnabled(on);
    const { error } = await supabase.from("flows").update({ enabled: on }).eq("id", flowId);
    if (!error) return toast.success(on ? t("Akış açıldı") : t("Akış kapatıldı"));
    setEnabled(!on);
    toast.error(t("Değiştirilemedi. Tekrar deneyin."));
  }

  async function start() {
    setBusy(true);
    const { error } = await supabase.rpc("start_flow_for", {
      p_flow_id: flowId,
      p_employee_id: person,
    });
    setBusy(false);
    if (error) return toast.error(error.code === "42501" ? t("Yetkiniz yok") : error.message);
    toast.success(t("Akış başlatıldı"));
    setPerson("");
    void load();
  }

  const set = (next: Trigger) => onDef({ ...def, trigger: next });
  return (
    <div className="flex flex-col gap-4">
      <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4">
        <Pick
          label={t("Bu akış ne zaman başlar?")}
          hint={def.form ? t("Başka bir seçim talep formunu taslaktan kaldırır.") : undefined}
          value={kind}
          options={Object.entries(TRIGGER_LABEL) as [string, string][]}
          onChange={(v) => onDef(withTrigger(def, v as Trigger["kind"] | "form"))}
        />
        {trigger?.kind === "status" && (
          <Pick
            label={t("Yeni durum")}
            value={trigger.status}
            options={STATUSES}
            onChange={(status) => set({ ...trigger, status })}
          />
        )}
        {trigger?.kind === "date" && (
          <>
            <Pick
              label={t("Hangi tarih")}
              value={trigger.field}
              options={DATE_FIELDS}
              onChange={(field) => set({ ...trigger, field })}
            />
            <Segment
              label={t("Zamanı")}
              value={trigger.offset_days < 0 ? "before" : "after"}
              options={[
                ["before", t("Gün kala")],
                ["after", t("Gün sonra")],
              ]}
              onChange={(v) =>
                set({
                  ...trigger,
                  offset_days: (v === "before" ? -1 : 1) * Math.abs(trigger.offset_days || 1),
                })
              }
            />
            <Field label={t("Kaç gün")}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={trigger.offset_days < 0 ? 1 : 0}
                  max={365}
                  value={daysText ?? Math.abs(trigger.offset_days)}
                  onChange={(e) => {
                    setDaysText(e.target.value);
                    const before = trigger.offset_days < 0;
                    const days = Math.trunc(Number(e.target.value));
                    if (e.target.value === "" || days < (before ? 1 : 0) || days > 365) return;
                    set({ ...trigger, offset_days: before ? -days : days });
                  }}
                  onBlur={() => setDaysText(undefined)}
                />
              )}
            </Field>
          </>
        )}
      </fieldset>
      {kind !== "form" && (
        <p className="text-sm text-foreground-muted">
          {t(
            "Çalışan bu akışı görmez ve sonucu kendisine bildirilmez. Haber vermek için akışa mesaj adımı ekleyin.",
          )}
          {kind === "hired" && ` ${t("Excel ile toplu aktarılan kişiler için başlamaz.")}`}
        </p>
      )}
      {published && published !== "form" && (
        <>
          {broken && (
            <Alert title={t("Çalışma bilgileri yüklenemedi")}>{t("Sayfayı yenileyin.")}</Alert>
          )}
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            {t("Yayındaki akış açık")}
            <Switch
              checked={enabled ?? true}
              disabled={!canEdit || enabled === undefined}
              onCheckedChange={(on) => void toggle(on)}
            />
          </label>
          {published === "manual" && canEdit && panel.permissions.has("employees.view") && (
            <div className="flex flex-col items-start gap-2">
              <Field label={t("Kimin için başlatılsın")}>
                {(p) => (
                  <SearchSelect
                    {...p}
                    label={t("Çalışanlar")}
                    value={person}
                    onChange={setPerson}
                    options={people.map((x) => ({ value: x.id, label: x.name }))}
                    placeholder={t("Çalışan seçin")}
                  />
                )}
              </Field>
              <Button size="sm" disabled={!person || busy || !enabled} onClick={() => void start()}>
                {busy ? t("Başlatılıyor…") : t("Başlat")}
              </Button>
            </div>
          )}
          {runs.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <h3 className="text-sm font-medium">{t("Son çalışmalar")}</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {runs.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {r.employees
                        ? `${r.employees.first_name} ${r.employees.last_name}`
                        : t("Silinen kişi")}
                    </span>
                    <span className="shrink-0 text-foreground-muted">
                      {new Date(r.started_at).toLocaleDateString(dateLocale())} ·{" "}
                      {RUN_LABEL[r.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {runs.some((r) => r.status === "failed") && (
            <Alert
              tone="info"
              title={t("Duran bir çalışma var; akışın adımlarını kontrol edin.")}
            />
          )}
        </>
      )}
    </div>
  );
}
