import { t } from "@motivera/ui/i18n";
import {
  Badge,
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
  Textarea,
  toast,
  Block,
  blockBodyClass,
  Rows,
} from "@motivera/ui";
import { Eye, Lock, OctagonAlert, Pencil, Plus, Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { DISCIPLINE_KINDS, type DisciplineRecord, fmt, inForce, todayIso } from "./discipline";
import { own } from "./payroll-section";

/** Discipline records of the card (decision 2026-12-15): readable dates, sealed description. */
export function DisciplineSection({
  panel,
  employeeId,
  name,
  initial,
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
  /** Dev preview only. */
  initial?: DisciplineRecord[];
}) {
  const canEdit = panel.permissions.has("employees.discipline.edit");
  const [records, setRecords] = useState<DisciplineRecord[] | undefined>(initial);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<DisciplineRecord | "new" | null>(null);
  const [removing, setRemoving] = useState<DisciplineRecord>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    supabase
      .from("employee_discipline")
      .select("id, kind, issued_on, ends_on, has_note")
      .eq("employee_id", employeeId)
      .order("issued_on", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return toast.error(t("Disiplin kayıtları yüklenemedi"));
        setRecords(data as DisciplineRecord[]);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId, initial, tick, panel.revision]);

  async function reveal(r: DisciplineRecord) {
    const { data, error } = await supabase.rpc("discipline_note", { p_id: r.id });
    if (error) return toast.error(t("Açıklama açılamadı"));
    setNotes((n) => ({ ...n, [r.id]: (data as string | null) ?? "" }));
  }

  async function remove() {
    if (!removing) return;
    const { error } = await supabase.rpc("delete_discipline_record", { p_id: removing.id });
    if (error) return toast.error(t("Silinemedi. Tekrar deneyin."));
    toast.success(t("Disiplin kaydı silindi"), { description: name });
    setRemoving(undefined);
    setTick((t) => t + 1);
  }

  const active = (records ?? []).filter((r) => inForce(r)).length;

  return (
    <Block
      title={t("Disiplin kayıtları")}
      icon={OctagonAlert}
      note={t(
        "Tarih ve tür onay akışlarında kullanılır. Açıklama şifreli saklanır; her açılışı kaydedilir.",
      )}
      action={
        <>
          <div className="flex items-center gap-2">
            {active > 0 && (
              <Badge tone="warning" dot>
                {t("{count} yürürlükte", { count: active })}
              </Badge>
            )}
            {canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>
                <Plus />
                {t("Kayıt ekle")}
              </Button>
            )}
          </div>
        </>
      }
      bodyClassName={blockBodyClass}
    >
      {!records ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : records.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Disiplin kaydı yok.")}</p>
      ) : (
        <div className="-mx-2.5 max-h-[min(26rem,50dvh)] overflow-y-auto">
          <Rows>
            {records.map((r) => {
              const label = DISCIPLINE_KINDS[r.kind] ?? r.kind;
              return (
                <li key={r.id} className="flex flex-col gap-2 px-2.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex min-w-0 flex-col text-sm">
                      <span className="font-medium">{label}</span>
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {fmt(r.issued_on)} ·{" "}
                        {r.ends_on ? t("Bitiş {date}", { date: fmt(r.ends_on) }) : t("Bitiş yok")}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {inForce(r) ? (
                        <Badge tone="warning">{t("Yürürlükte")}</Badge>
                      ) : (
                        <Badge tone="neutral">{t("Sona erdi")}</Badge>
                      )}
                      {r.has_note && notes[r.id] === undefined && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => reveal(r)}
                          aria-label={t("{name} açıklamasını göster", { name: label })}
                        >
                          <Eye />
                          {t("Açıklama")}
                        </Button>
                      )}
                      {canEdit && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t("{name} kaydını düzenle", { name: label })}
                            onClick={() => setEditing(r)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t("{name} kaydını sil", { name: label })}
                            onClick={() => setRemoving(r)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      )}
                    </span>
                  </div>
                  {notes[r.id] !== undefined && (
                    <p className="flex gap-2 rounded-control bg-surface-muted px-3 py-2 text-sm whitespace-pre-line">
                      <Lock
                        className="mt-0.5 size-3.5 shrink-0 text-foreground-muted"
                        aria-hidden
                      />
                      {notes[r.id] || t("Açıklama yok.")}
                    </p>
                  )}
                </li>
              );
            })}
          </Rows>
        </div>
      )}
      {editing && (
        <RecordDialog
          employeeId={employeeId}
          record={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotes({});
            setTick((t) => t + 1);
          }}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t("Disiplin kaydı silinsin mi?")}
        description={`${name} · ${removing ? (DISCIPLINE_KINDS[removing.kind] ?? "") : ""}`}
        points={[
          t("Kayıt açıklamasıyla birlikte karttan silinir."),
          t("Bu kayda bakan akış kuralları onu artık saymaz."),
          t("Bu işlem geri alınamaz."),
        ]}
        confirmLabel={t("Kaydı sil")}
        onConfirm={remove}
      />
    </Block>
  );
}

function RecordDialog({
  employeeId,
  record,
  onClose,
  onSaved,
}: {
  employeeId: string;
  record: DisciplineRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState(record?.kind ?? "written_warning");
  const [issued, setIssued] = useState(record?.issued_on ?? "");
  const [ends, setEnds] = useState(record?.ends_on ?? "");
  const [note, setNote] = useState("");
  // A change rewrites the sealed note, so an existing one is opened (and audited) first.
  const [noteReady, setNoteReady] = useState(!record?.has_note);
  const [errors, setErrors] = useState<{ issued?: string; ends?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!record?.has_note) return;
    supabase.rpc("discipline_note", { p_id: record.id }).then(({ data, error }) => {
      if (error) return setErrors({ form: t("Açıklama açılamadı; kayıt şimdi değiştirilemez.") });
      setNote((data as string | null) ?? "");
      setNoteReady(true);
    });
  }, [record]);

  async function save() {
    const e: typeof errors = {};
    if (!issued) e.issued = t("Karar tarihini girin");
    else if (issued > todayIso()) e.issued = t("Bugünden sonra olamaz");
    if (ends && issued && ends < issued) e.ends = t("Karar tarihinden önce olamaz");
    if (e.issued || e.ends) return setErrors(e);
    setBusy(true);
    const { error } = await supabase.rpc("save_discipline_record", {
      p_employee_id: employeeId,
      p_id: record?.id ?? null,
      p_kind: kind,
      p_issued_on: issued,
      p_ends_on: ends || null,
      p_note: note,
    });
    setBusy(false);
    if (error)
      return setErrors({
        form: error.code === "P0001" ? error.message : t("Kaydedilemedi. Tekrar deneyin."),
      });
    toast.success(record ? t("Disiplin kaydı güncellendi") : t("Disiplin kaydı eklendi"));
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={OctagonAlert}
        title={record ? t("Disiplin kaydını düzenle") : t("Disiplin kaydı ekle")}
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Tür")} className="sm:col-span-2">
              {(p) => (
                <Select value={kind} onValueChange={setKind}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(DISCIPLINE_KINDS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t("Karar tarihi")} error={errors.issued}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={issued}
                  onChange={(e) => setIssued(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("Bitiş tarihi")} hint={t("Boşsa süresiz")} error={errors.ends}>
              {(p) => (
                <Input {...p} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
              )}
            </Field>
          </div>
          <Field
            label={t("Açıklama")}
            hint={t("Şifreli saklanır. Tutanak tarihi ve konusu yeterlidir.")}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={4}
                maxLength={2000}
                disabled={!noteReady}
                placeholder={noteReady ? "" : t("Açılıyor…")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          {errors.form && <p className="text-sm font-medium text-danger">{errors.form}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" disabled={busy || !noteReady}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
