import { Avatar, Button, ConfirmDialog, Field, Input } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { useState } from "react";
import { supabase } from "../lib/supabase";
import { fail, type Period, type Row, score } from "./performance-data";
import { Flags } from "./performance-flags";

const show = (n: number | null) => (n === null ? "—" : score(n));

/** Every score side by side; a change needs a reason. HR's own row stays closed. */
export function Calibration({
  period,
  rows,
  selfId,
  onPick,
  onSaved,
}: {
  period: Period;
  rows: Row[];
  selfId: string | undefined;
  onPick: (id: string) => void;
  onSaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<Row>();
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const next = Number(value.replace(",", "."));
  const teams = [...new Set(rows.map((r) => r.team).filter(Boolean))] as string[];
  const average = (team: string) => {
    const all = rows
      .filter((r) => r.team === team && r.raw_score !== null)
      .map((r) => Number(r.calibrated_score ?? r.raw_score));
    return all.length ? all.reduce((a, b) => a + b, 0) / all.length : null;
  };

  async function save(to: number | null) {
    const { error } = await supabase.rpc("perf_calibrate", {
      p_period_id: period.id,
      p_employee_id: editing!.employee_id,
      p_score: to,
      p_reason: reason,
    });
    if (error) return void fail(error);
    setEditing(undefined);
    await onSaved();
  }

  return (
    <section className="flex min-w-0 flex-col gap-4">
      {teams.length > 1 && (
        <ul className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
          {teams.map((team) => (
            <li key={team}>
              <span className="text-foreground-muted">{t("{team} ortalaması", { team })} </span>
              <span className="font-semibold tabular-nums">{show(average(team))}</span>
            </li>
          ))}
        </ul>
      )}
      {/* relative: keeps the screen-reader-only header inside the scroller */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-foreground-muted">
              <th className="py-2 pr-3 font-medium">{t("Kişi")}</th>
              <th className="px-3 py-2 text-right font-medium">{t("Kendisi")}</th>
              <th className="px-3 py-2 text-right font-medium">{t("Yönetici")}</th>
              {period.use_peers && (
                <th className="px-3 py-2 text-right font-medium">{t("Arkadaşlar")}</th>
              )}
              <th className="px-3 py-2 text-right font-medium">{t("Ham")}</th>
              <th className="px-3 py-2 text-right font-medium">{t("Son puan")}</th>
              <th className="px-3 py-2 font-medium">{t("Uyarılar")}</th>
              <th className="py-2 pl-3">
                <span className="sr-only">{t("İşlem")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => {
              const own = r.employee_id === selfId;
              const changed = r.calibrated_score !== null && r.raw_score !== null;
              return (
                <tr key={r.employee_id}>
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      className="flex items-center gap-3 text-left font-medium"
                      onClick={() => onPick(r.employee_id)}
                    >
                      <Avatar name={r.full_name} id={r.employee_id} size={32} />
                      {r.full_name}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{show(r.self_score)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{show(r.manager_score)}</td>
                  {period.use_peers && (
                    <td className="px-3 py-2 text-right tabular-nums">{show(r.peer_score)}</td>
                  )}
                  <td className="px-3 py-2 text-right tabular-nums">{show(r.raw_score)}</td>
                  <td className="px-3 py-2 text-right font-semibold whitespace-nowrap tabular-nums">
                    {own || r.raw_score === null ? "—" : show(r.calibrated_score ?? r.raw_score)}
                    {changed && (
                      <span className="ml-1 font-normal text-foreground-muted">
                        ({r.calibrated_score! > r.raw_score! ? "+" : "−"}
                        {score(Math.abs(r.calibrated_score! - r.raw_score!))})
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <Flags row={r} period={period} />
                    </span>
                  </td>
                  <td className="py-2 pl-3 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={own || r.raw_score === null}
                      title={
                        own
                          ? t("Kendi puanınızı düzeltemezsiniz")
                          : r.raw_score === null
                            ? t("Eksik veride puan düzeltilemez")
                            : undefined
                      }
                      onClick={() => {
                        setEditing(r);
                        setValue(r.calibrated_score === null ? "" : String(r.calibrated_score));
                        setReason(r.calibration_reason ?? "");
                      }}
                    >
                      {t("Düzelt")}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.some((r) => r.raw_score === null) && (
        <p className="text-sm text-foreground-muted">
          {t(
            "Eksik veride puan hesaplanmaz ve düzeltilemez. Aşamayı geri alıp tamamlayabilirsiniz.",
          )}
        </p>
      )}
      <ConfirmDialog
        open={Boolean(editing)}
        onOpenChange={(o) => !o && setEditing(undefined)}
        tone="primary"
        title={t("{name}: puan düzeltilsin mi?", { name: editing?.full_name ?? "" })}
        description={t("Ham puan {score}. Gerekçe kayda geçer.", {
          score: show(editing?.raw_score ?? null),
        })}
        confirmLabel={t("Puanı kaydet")}
        onConfirm={() => {
          if (!(next >= 1 && next <= 5) || !reason.trim())
            return void fail({ code: "22023", message: t("1-5 arası puan ve gerekçe yazın") });
          void save(next);
        }}
      >
        <div className="flex flex-col gap-3">
          <Field label={t("Yeni puan (1-5)")}>
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Gerekçe")}>
            {(p) => (
              <Input
                {...p}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          {editing?.calibrated_score != null && (
            <Button variant="secondary" className="self-start" onClick={() => void save(null)}>
              {t("Düzeltmeyi kaldır")}
            </Button>
          )}
        </div>
      </ConfirmDialog>
    </section>
  );
}
