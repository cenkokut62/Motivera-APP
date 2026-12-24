import { ArrowRight, EyeOff, FileClock, ShieldCheck, SlidersHorizontal } from "@motivera/ui/icons";
import {
  Alert,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Field,
  IconTile,
  Input,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { DAY, STATUS, type Tenant } from "./tenants";

type Status = Tenant["status"];

interface LifecycleEvent {
  id: number;
  /** owner: HQ moved the ownership, the status did not change. */
  event: "status" | "owner";
  from: Status;
  to: Status;
  trialEndsAt: string | null;
  reason: string;
  actor: string;
  at: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

async function loadHistory(tenantId: string): Promise<LifecycleEvent[]> {
  const { data, error } = await supabase
    .from("tenant_lifecycle_events")
    .select("id, event, from_status, to_status, trial_ends_at, reason, actor_user_id, created_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const actorIds = [...new Set(data.map((e) => e.actor_user_id).filter(Boolean))];
  const { data: actors } = actorIds.length
    ? await supabase
        .from("user_profiles")
        .select("user_id, email, full_name")
        .in("user_id", actorIds)
    : { data: [] };
  const byId = new Map((actors ?? []).map((a) => [a.user_id, a.full_name ?? a.email]));
  return data.map((e) => ({
    id: e.id,
    event: e.event,
    from: e.from_status,
    to: e.to_status,
    trialEndsAt: e.trial_ends_at,
    reason: e.reason,
    actor: byId.get(e.actor_user_id) ?? "Silinmiş kullanıcı",
    at: e.created_at,
  }));
}

/** What HQ changed on the firm and why, newest first, down to its registration. */
export function TenantHistory({ tenant }: { tenant: Tenant }) {
  const { revision } = useHq();
  const [events, setEvents] = useState<LifecycleEvent[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadHistory(tenant.id).then(
      (e) => {
        if (cancelled) return;
        setEvents(e);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [tenant.id, revision]);

  return (
    <Block
      title="Durum geçmişi"
      icon={FileClock}
      note="Durum ve sahiplik değişiklikleri, gerekçeleriyle."
      bodyClassName={blockBodyClass}
    >
      {failed && (
        <Alert title="Geçmiş yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {!events && !failed && (
        <p role="status" className="text-sm text-foreground-muted">
          Yükleniyor…
        </p>
      )}
      {events && (
        <ol className="flex flex-col">
          {events.map((e) => (
            <Moment key={e.id} at={e.at} by={e.actor}>
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium">
                {e.event === "owner" ? (
                  "Firma sahibi değişti"
                ) : (
                  <>
                    {STATUS[e.from].label}
                    <ArrowRight aria-hidden className="size-3.5 text-foreground-muted" />
                    <span className="sr-only">durumundan</span>
                    {STATUS[e.to].label}
                  </>
                )}
              </p>
              {e.trialEndsAt && (
                <p className="text-[0.8125rem] text-foreground-muted">
                  Deneme {dateFmt.format(new Date(e.trialEndsAt))} tarihine kadar
                </p>
              )}
              <p className="text-sm [overflow-wrap:anywhere]">{e.reason}</p>
            </Moment>
          ))}
          <Moment at={tenant.createdAt}>
            <p className="text-sm font-medium">Firma kaydoldu</p>
          </Moment>
        </ol>
      )}
    </Block>
  );
}

function Moment({ at, by, children }: { at: string; by?: string; children: React.ReactNode }) {
  return (
    <li className="relative flex flex-col gap-0.5 pb-6 pl-6 before:absolute before:top-3 before:bottom-0 before:left-[0.3125rem] before:w-px before:bg-border last:pb-0 last:before:hidden">
      <span
        aria-hidden
        className="absolute top-1.5 left-0 size-[0.6875rem] rounded-full border-2 border-border-strong bg-background"
      />
      {children}
      <p className="text-[0.8125rem] text-foreground-muted">
        <time dateTime={at}>{dateTimeFmt.format(new Date(at))}</time>
        {by && `, ${by}`}
      </p>
    </li>
  );
}

/** Rare and heavy actions on the firm; nothing when the person may do none of them. */
export function TenantActions({ tenant }: { tenant: Tenant }) {
  const { permissions } = useHq();
  const transfer = permissions.has("hq.tenants.transfer") && tenant.status !== "anonymized";
  const anonymize = permissions.has("hq.tenants.manage") && tenant.status === "anonymization_ready";
  if (!transfer && !anonymize) return null;
  return (
    <Block title="Yönetim işlemleri" icon={SlidersHorizontal}>
      <Rows>
        {transfer && <OwnerRow tenant={tenant} />}
        {anonymize && <AnonymizeRow tenant={tenant} />}
      </Rows>
    </Block>
  );
}

interface Candidate {
  employee_id: string;
  full_name: string;
  email: string;
}

/** Moves the firm to another employee when its owner cannot be reached (doc §5). */
function OwnerRow({ tenant, ...row }: { tenant: Tenant }) {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Candidate[]>();
  const [employeeId, setEmployeeId] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ employee?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function show() {
    setEmployeeId("");
    setReason("");
    setErrors({});
    setAlert(null);
    setPeople(undefined);
    setOpen(true);
    const { data, error } = await supabase.rpc("hq_owner_candidates", { p_tenant_id: tenant.id });
    if (error) return setAlert("Çalışanlar yüklenemedi. Pencereyi kapatıp tekrar açın.");
    setPeople(data as Candidate[]);
  }

  async function submit() {
    const next = {
      employee: employeeId ? undefined : "Yeni sahibi seçin",
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.employee || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_transfer_owner", {
      p_tenant_id: tenant.id,
      p_employee_id: employeeId,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error)
      return setAlert(
        error.code === "P0001"
          ? error.message
          : error.code === "42501"
            ? "Bu işlem için yetkiniz yok."
            : "Sahiplik devredilemedi. Tekrar deneyin.",
      );
    setOpen(false);
    refresh();
    toast.success("Firma sahibi değişti");
  }

  return (
    <Row
      {...row}
      lead={<IconTile icon={ShieldCheck} />}
      title="Firma sahipliği"
      detail="Sahibe ulaşılamıyorsa kullanın. Normalde sahip, panelindeki Firma profili sayfasından kendisi devreder."
    >
      <Button size="sm" variant="secondary" onClick={() => void show()}>
        Sahipliği devret
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`${tenant.name} firmasının sahibi değiştirilsin mi?`}
        points={[
          "Değişiklik hemen olur, yeni sahibin onayı beklenmez.",
          "“Firma Sahibi” rolü yeni sahibe geçer. Eski sahibin kartı ve diğer rolleri kalır.",
          "İkisine de e-posta gider. Gerekçe firmanın geçmişinde kalır.",
        ]}
        acknowledge="Talebin firmadan geldiğini doğruladım"
        confirmLabel="Sahipliği devret"
        busy={busy}
        onConfirm={() => void submit()}
      >
        <div className="flex flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Yeni sahip"
            error={errors.employee}
            hint={
              people?.length === 0
                ? "Uygun kimse yok. Yeni sahibin aktif kartı ve e-postalı hesabı olmalı."
                : "Aktif kartı ve e-postalı hesabı olan çalışanlar listelenir."
            }
          >
            {(p) => (
              <Select value={employeeId} onValueChange={setEmployeeId} disabled={!people?.length}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder="Bir çalışan seçin" />
                </SelectTrigger>
                <SelectContent>
                  {people?.map((c) => (
                    <SelectItem key={c.employee_id} value={c.employee_id}>
                      {c.full_name} ({c.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Gerekçe" error={errors.reason} hint="Geçmişte kalır. Kişi adı yazmayın.">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                placeholder="Örn. sahip işten ayrıldı, talep imzalı yazıyla geldi"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
      </ConfirmDialog>
    </Row>
  );
}

const ANONYMIZE_ERRORS: Record<string, string> = {
  "42501": "Bu işlem için yetkiniz yok.",
  "22023": "Firmanın durumu veya adı değişmiş. Sayfayı yenileyip tekrar deneyin.",
  "55000": "Firmanın Polar aboneliği sürüyor. Önce aboneliği Polar'da sonlandırın.",
};

/** Deletes the firm's data for good (doc §14.3); offered only after 30 locked days. */
function AnonymizeRow({ tenant, ...row }: { tenant: Tenant }) {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ name?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function show() {
    setName("");
    setReason("");
    setErrors({});
    setAlert(null);
    setOpen(true);
  }

  async function submit() {
    const next = {
      name: name.trim() === tenant.name.trim() ? undefined : "Firma adını aynen yazın",
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.name || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_anonymize_tenant", {
      p_tenant_id: tenant.id,
      p_confirm_name: name.trim(),
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error)
      return setAlert(
        ANONYMIZE_ERRORS[error.code] ?? "Firma anonimleştirilemedi, hiçbir veri silinmedi.",
      );
    setOpen(false);
    refresh();
    toast.success("Firma anonimleştirildi");
  }

  return (
    <Row
      {...row}
      lead={<IconTile icon={EyeOff} tone="danger" />}
      title="Firmayı anonimleştir"
      detail="30 günlük kilitli dönem doldu. Firmanın verisi kalıcı olarak silinir."
    >
      <Button size="sm" variant="danger" onClick={show}>
        Anonimleştir…
      </Button>
      <ConfirmDialog
        icon={<EyeOff />}
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`${tenant.name} anonimleştirilsin mi?`}
        description="Bu işlem geri alınamaz."
        points={[
          "Personel, talepler, izinler, duyurular, evraklar ve kayıt bilgileri silinir.",
          "Başka firması olmayan kişilerin giriş hesapları silinir.",
          "Yüklenen dosyalar bir sonraki saatlik çalışmada silinir.",
          "Durum geçmişi ve ödeme bağlantısı kalır; firma adı ve adresi de kaldırılır.",
        ]}
        acknowledge="Firmanın istediği veri kopyası teslim edildi veya kopya istenmedi"
        confirmLabel="Kalıcı olarak anonimleştir"
        busy={busy}
        onConfirm={submit}
      >
        <div className="flex flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Firma adı"
            error={errors.name}
            hint={`Onaylamak için "${tenant.name}" yazın.`}
          >
            {(p) => (
              <Input
                {...p}
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Gerekçe"
            error={errors.reason}
            hint="Geçmişte kalır. Kişi veya firma adı yazmayın."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                placeholder="Örn. 30 günlük süre doldu, ödeme gelmedi"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
      </ConfirmDialog>
    </Row>
  );
}

type Action = "trial" | "active" | "locked";
const ACTIONS: Record<Action, string> = {
  trial: "Deneme süresini uzat",
  active: "Aktifleştir (havale ile ödeme)",
  locked: "Kilitle",
};

/** The button that does it. */
const CONFIRM: Record<Action, string> = {
  trial: "Süreyi uzat",
  active: "Aktifleştir",
  locked: "Kilitle",
};

/** yyyy-mm-dd for <input type="date">, in local time. */
function isoDay(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Page header button and its dialog. */
export function StatusButton({ tenant }: { tenant: Tenant }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          Durumu değiştir
        </Button>
      </DialogTrigger>
      {open && <StatusDialog tenant={tenant} onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function StatusDialog({ tenant, onDone }: { tenant: Tenant; onDone: () => void }) {
  const { refresh } = useHq();
  // Unlock = extend the trial or activate; the current status is never offered again (except trial).
  const choices = (Object.keys(ACTIONS) as Action[]).filter(
    (a) => a === "trial" || a !== tenant.status,
  );
  const [action, setAction] = useState<Action | "">("");
  const [until, setUntil] = useState(() => isoDay(new Date(Date.now() + 7 * DAY)));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ until?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!action) return;
    // End of the chosen day, local time.
    const ends = action === "trial" ? new Date(`${until}T23:59:59`) : null;
    const next = {
      until:
        ends && !(ends.getTime() > Date.now()) ? "Bugünden sonraki bir tarih seçin" : undefined,
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.until || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_set_tenant_status", {
      p_tenant_id: tenant.id,
      p_status: action,
      p_reason: reason.trim(),
      p_trial_ends_at: ends?.toISOString() ?? null,
    });
    setBusy(false);
    if (error)
      return setAlert(
        error.code === "42501"
          ? "Bu işlem için yetkiniz yok."
          : "Durum değiştirilemedi. Sayfayı yenileyip tekrar deneyin.",
      );
    onDone();
    refresh();
    toast.success(`${tenant.name}: ${STATUS[action].label}`);
  }

  return (
    <DialogContent
      icon={SlidersHorizontal}
      title="Firmanın durumu değiştirilsin mi?"
      description="Değişiklik firmanın açık oturumlarına hemen uygulanır ve geçmişe gerekçesiyle yazılır."
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Vazgeç</Button>
          </DialogClose>
          <Button
            variant={action === "locked" ? "danger" : "primary"}
            disabled={!action || busy}
            onClick={() => void submit()}
          >
            {busy ? "Kaydediliyor…" : action ? CONFIRM[action] : "Kaydet"}
          </Button>
        </>
      }
    >
      {alert && <Alert>{alert}</Alert>}
      <Field label="İşlem">
        {(p) => (
          <Select value={action} onValueChange={(v) => setAction(v as Action)}>
            <SelectTrigger {...p}>
              <SelectValue placeholder="Bir işlem seçin" />
            </SelectTrigger>
            <SelectContent>
              {choices.map((a) => (
                <SelectItem key={a} value={a}>
                  {ACTIONS[a]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {action === "trial" && (
        <Field label="Deneme bitişi" error={errors.until} hint="Seçilen günün sonunda biter.">
          {(p) => (
            <Input
              {...p}
              type="date"
              min={isoDay(new Date())}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          )}
        </Field>
      )}
      {action === "locked" && (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-foreground-muted">
          <li>Çalışanlar panele ve mobil uygulamaya giremez.</li>
          <li>Firma Sahibi yalnızca ödeme yapmak ve verisini indirmek için girebilir.</li>
          <li>30 gün kilitli kalırsa firma anonimleştirme kuyruğuna girer.</li>
        </ul>
      )}
      {action && (
        <Field label="Gerekçe" error={errors.reason}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={500}
              placeholder={
                action === "active"
                  ? "Örn. 12 Aralık tarihli havale alındı, dekont no 4821"
                  : action === "locked"
                    ? "Örn. iki ödeme hatırlatmasına yanıt yok"
                    : "Örn. satın alma onayı bekleniyor, bir hafta ek süre"
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      )}
    </DialogContent>
  );
}
