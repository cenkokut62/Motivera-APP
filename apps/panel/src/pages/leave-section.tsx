import { Button, Dialog, DialogContent, Field, Input, Textarea, toast } from "@motivera/ui";
import { Plus } from "lucide-react";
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

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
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
    <section className="flex flex-col gap-4 rounded-card border border-border bg-background p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-heading text-sm font-semibold">Yıllık izin</h3>
          <p className="text-[0.8125rem] text-foreground-muted">
            Hakediş işe giriş tarihinin her yıl dönümünde yönetmeliğe göre eklenir.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            {!hasOpening && (
              <Button size="sm" variant="secondary" onClick={() => setEditing("opening")}>
                Başlangıç bakiyesi
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setEditing("adjust")}>
              <Plus />
              Düzeltme
            </Button>
          </div>
        )}
      </div>
      {leave === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {leave === null && <p className="text-sm text-foreground-muted">İzin bilgisi alınamadı.</p>}
      {leave && (
        <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Kalan izin" value={`${fmtDays(leave.balance)} gün`} strong />
            <Stat label="Hak edilen" value={`${fmtDays(leave.accrued)} gün`} />
            <Stat label="Kullanılan" value={`${fmtDays(leave.used)} gün`} />
            <Stat
              label="Sonraki hak"
              value={
                leave.next_accrual_on
                  ? `${fmtDays(leave.annual_days ?? 0)} gün · ${fmt(leave.next_accrual_on)}`
                  : "—"
              }
            />
          </dl>
          {!leave.hire_date && (
            <p className="text-[0.8125rem] text-foreground-muted">
              İşe giriş tarihi girilmediği için hakediş hesaplanamıyor.
            </p>
          )}
        </>
      )}
      {entries && entries.length > 0 && (
        <ul className="flex max-h-[min(20rem,45dvh)] flex-col divide-y divide-border overflow-y-auto">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{entryLabel(e)}</span>
                <span className="text-[0.8125rem] text-foreground-muted">{fmt(e.on_date)}</span>
              </span>
              <span className="font-medium tabular-nums">
                {e.days > 0 ? "+" : ""}
                {fmtDays(e.days)} gün
              </span>
            </li>
          ))}
        </ul>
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
    </section>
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
        kind === "opening" ? "Gün sayısını yazın (0 ya da üstü)" : "Sıfırdan farklı bir gün yazın",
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
      return setError(e.code === "23505" ? "Başlangıç bakiyesi zaten girilmiş" : "Kaydedilemedi");
    toast.success(kind === "opening" ? "Başlangıç bakiyesi kaydedildi" : "Düzeltme kaydedildi");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={kind === "opening" ? "Başlangıç bakiyesi" : "İzin düzeltmesi"}
        description={
          kind === "opening"
            ? "Bugün itibarıyla kalan izin gününü yazın. Bundan önceki hakediş ve kullanım sayılmaz; bir kez girilir."
            : "Kalan izne eklemek için artı, düşmek için eksi yazın (örnek: -2). Düzeltme silinemez, ters kayıtla geri alınır."
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              Kaydet
            </Button>
          </>
        }
      >
        <form onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label="Gün sayısı" error={error} hint="Yarım gün için 0,5 yazın">
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            )}
          </Field>
          <Field label="Açıklama" hint="İsteğe bağlı">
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
