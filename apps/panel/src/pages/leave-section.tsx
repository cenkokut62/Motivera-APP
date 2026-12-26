import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Textarea,
  toast,
  Block,
  blockBodyClass,
  Rows,
} from "@motivera/ui";
import { CalendarDays, Plus } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { entryLabel, fmtDays, parseDays } from "./leave";
import { own } from "./payroll-section";

interface Leave {
  accrued: number;
  adjusted: number;
  used: number;
  balance: number;
  annual_days: number | null;
  next_accrual_on: string | null;
  hire_date: string | null;
}
interface Entry {
  id: string;
  kind: string;
  days: number;
  on_date: string;
  note: string | null;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const fmt = (iso: string) => dateFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00`));

/** Annual leave on the personnel card (doc §10, F4.1): balance, how it adds up and the ledger. */
export function LeaveSection({ panel, employeeId }: { panel: PanelState; employeeId: string }) {
  const canEdit = panel.permissions.has("employees.leave.edit");
  const [leave, setLeave] = useState<Leave | null>();
  const [entries, setEntries] = useState<Entry[]>();
  const [editing, setEditing] = useState<"opening" | "adjust">();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_leave", { p_employee_id: employeeId }).then(({ data, error }) => {
      if (!cancelled) setLeave(error ? null : ((data as unknown as Leave[])[0] ?? null));
    });
    supabase
      .from("leave_entries")
      .select("id, kind, days, on_date, note")
      .eq("employee_id", employeeId)
      .order("on_date", { ascending: false })
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setEntries((data as Entry[] | null) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId, tick, panel.revision]);

  const hasOpening = entries?.some((e) => e.kind === "opening") ?? false;

  return (
    <Block
      title={t("Yıllık izin")}
      icon={CalendarDays}
      note={t("Hakediş işe giriş tarihinin her yıl dönümünde yönetmeliğe göre eklenir.")}
      action={
        canEdit && (
          <div className="flex gap-2">
            {!hasOpening && (
              <Button size="sm" variant="secondary" onClick={() => setEditing("opening")}>
                {t("Başlangıç bakiyesi")}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setEditing("adjust")}>
              <Plus />
              {t("Düzeltme")}
            </Button>
          </div>
        )
      }
      bodyClassName={blockBodyClass}
    >
      {leave === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {leave === null && (
        <p className="text-sm text-foreground-muted">{t("İzin bilgisi alınamadı.")}</p>
      )}
      {leave && (
        <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat
              label={t("Kalan izin")}
              value={t("{days} gün", { days: fmtDays(leave.balance), count: leave.balance })}
              strong
            />
            <Stat
              label={t("Hak edilen")}
              value={t("{days} gün", { days: fmtDays(leave.accrued), count: leave.accrued })}
            />
            <Stat
              label={t("Kullanılan")}
              value={t("{days} gün", { days: fmtDays(leave.used), count: leave.used })}
            />
            <Stat
              label={t("Sonraki hak")}
              value={
                leave.next_accrual_on
                  ? `${t("{days} gün", { days: fmtDays(leave.annual_days ?? 0), count: leave.annual_days ?? 0 })} · ${fmt(leave.next_accrual_on)}`
                  : "—"
              }
            />
          </dl>
          {!leave.hire_date && (
            <p className="text-[0.8125rem] text-foreground-muted">
              {t("İşe giriş tarihi girilmediği için hakediş hesaplanamıyor.")}
            </p>
          )}
        </>
      )}
      {entries && entries.length > 0 && (
        <div className="-mx-2.5 max-h-[min(20rem,45dvh)] overflow-y-auto">
          <Rows>
            {entries.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between gap-3 px-2.5 py-2.5 text-sm"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{entryLabel(e)}</span>
                  <span className="text-[0.8125rem] text-foreground-muted">{fmt(e.on_date)}</span>
                </span>
                <span className="font-medium tabular-nums">
                  {e.days > 0 ? "+" : ""}
                  {t("{days} gün", { days: fmtDays(e.days), count: e.days })}
                </span>
              </li>
            ))}
          </Rows>
        </div>
      )}
      {editing && (
        <EntryDialog
          panel={panel}
          employeeId={employeeId}
          kind={editing}
          onClose={() => setEditing(undefined)}
          onDone={() => {
            setEditing(undefined);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Block>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className={strong ? "font-heading text-2xl font-semibold" : "text-sm font-medium"}>
        {value}
      </dd>
    </div>
  );
}

function EntryDialog({
  panel,
  employeeId,
  kind,
  onClose,
  onDone,
}: {
  panel: PanelState;
  employeeId: string;
  kind: "opening" | "adjust";
  onClose: () => void;
  onDone: () => void;
}) {
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    const n = parseDays(days, kind === "opening");
    if (n === null)
      return setError(
        kind === "opening"
          ? t("Gün sayısını yazın (0 ya da üstü)")
          : t("Sıfırdan farklı bir gün yazın"),
      );
    setBusy(true);
    const { error: e } = await supabase.from("leave_entries").insert({
      tenant_id: panel.tenantId,
      employee_id: employeeId,
      kind,
      days: n,
      note: note.trim() || null,
    });
    setBusy(false);
    if (e)
      return setError(
        e.code === "23505" ? t("Başlangıç bakiyesi zaten girilmiş") : t("Kaydedilemedi"),
      );
    toast.success(
      kind === "opening" ? t("Başlangıç bakiyesi kaydedildi") : t("Düzeltme kaydedildi"),
    );
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CalendarDays}
        title={kind === "opening" ? t("Başlangıç bakiyesi") : t("İzin düzeltmesi")}
        description={
          kind === "opening"
            ? t(
                "Bugün itibarıyla kalan izin gününü yazın. Bundan önceki hakediş ve kullanım sayılmaz; bir kez girilir.",
              )
            : t(
                "Kalan izne eklemek için artı, düşmek için eksi yazın (örnek: -2). Düzeltme silinemez, ters kayıtla geri alınır.",
              )
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {t("Kaydet")}
            </Button>
          </>
        }
      >
        <form onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label={t("Gün sayısı")} error={error} hint={t("Yarım gün için 0,5 yazın")}>
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Açıklama")} hint={t("İsteğe bağlı")}>
            {(p) => (
              <Textarea
                {...p}
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
