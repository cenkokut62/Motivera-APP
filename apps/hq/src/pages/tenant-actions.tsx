import { type CouponTerms, type FeatureKey, couponText } from "@motivera/shared";
import {
  ArrowRight,
  CalendarCheck,
  CircleCheck,
  CreditCard,
  EyeOff,
  FileClock,
  Headphones,
  House,
  LockKeyholeOpen,
  Mail,
  MessageSquareText,
  ShieldCheck,
  Smartphone,
  SlidersHorizontal,
  UserRound,
  Zap,
} from "@motivera/ui/icons";
import {
  Alert,
  type AnimatedIcon,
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
  formatKurus,
  toast,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAddressAction, useFirmRevision, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { DemoDataRow } from "./demo-tools";
import { featureLabels } from "./module-select";
import { DAY, STATUS, type Tenant } from "./tenants";
import { dayText } from "./transfer-dialog";

type Status = Tenant["status"];

/** One line of private.hq_tenant_timeline. */
interface TimelineEvent {
  kind:
    | "created"
    | "status"
    | "owner"
    | "billing"
    | "two_factor"
    | "assigned"
    | "automation"
    | "mail"
    | "visit"
    | "note"
    | "task"
    | "ticket"
    | "solved";
  at: string;
  by: string | null;
  text: string | null;
  from: Status | null;
  to: Status | null;
  until: string | null;
  /** The support ticket. */
  ref: string | null;
  data: BillingChange | null;
}

/** What HQ did to the subscription (private.log_billing). */
type BillingChange =
  | { type: "transfer"; amount: number; plan: string; seats: number; until: string }
  | { type: "edit"; plan: string; seats: number; until: string }
  | { type: "end" | "resume"; until: string }
  | { type: "void"; amount: number }
  | { type: "open"; features: FeatureKey[]; until: string | null }
  | { type: "close"; features: FeatureKey[] }
  | ({ type: "coupon"; name: string } & CouponTerms)
  | { type: "coupon_off"; name: string }
  | { type: "coupon_used"; name: string; percent: number };

function billingTitle(c: BillingChange) {
  switch (c.type) {
    case "transfer":
      return `${formatKurus(c.amount)} havale: ${c.plan}, ${c.seats} çalışan, ${dayText(c.until)} gününe kadar`;
    case "edit":
      return `Abonelik düzenlendi: ${c.plan}, ${c.seats} çalışan, ${dayText(c.until)} gününe kadar`;
    case "end":
      return `Abonelik ${dayText(c.until)} günü bitecek`;
    case "resume":
      return "Aboneliğin bitişi geri alındı";
    case "void":
      return `${formatKurus(c.amount)} havale kaydı geri alındı`;
    case "open":
      return `Ek modül açıldı: ${featureLabels(c.features)}, ${c.until ? `${dayText(c.until)} gününe kadar` : "süresiz"}`;
    case "close":
      return `Ek modül kapatıldı: ${featureLabels(c.features)}`;
    case "coupon":
      return `İndirim kuponu verildi: ${c.name} (${couponText(c)})`;
    case "coupon_off":
      return `İndirim kuponu geri alındı: ${c.name}`;
    case "coupon_used":
      return `${c.name} kuponuyla %${c.percent} indirimli abonelik başladı`;
  }
}

const KIND: Record<TimelineEvent["kind"], { title: string; icon: AnimatedIcon }> = {
  created: { title: "Firma kaydoldu", icon: House },
  status: { title: "Durum değişti", icon: SlidersHorizontal },
  owner: { title: "Firma sahibi değişti", icon: ShieldCheck },
  billing: { title: "Abonelik değişti", icon: CreditCard },
  two_factor: { title: "İki adımlı doğrulama sıfırlandı", icon: Smartphone },
  assigned: { title: "HQ sorumlusu atandı", icon: UserRound },
  automation: { title: "Otomasyon kuralı çalıştı", icon: Zap },
  mail: { title: "Firma sahibine e-posta", icon: Mail },
  visit: { title: "Motivera firmanın paneline girdi", icon: LockKeyholeOpen },
  note: { title: "Ekip içi not", icon: MessageSquareText },
  task: { title: "Takip görevi tamamlandı", icon: CalendarCheck },
  ticket: { title: "Destek kaydı açıldı", icon: Headphones },
  solved: { title: "Destek kaydı çözüldü", icon: CircleCheck },
};
const ALL = "all";

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** Everything that happened with the firm, newest first, down to its registration. */
export function TenantTimeline({ tenant }: { tenant: Tenant }) {
  const revision = useFirmRevision();
  const [events, setEvents] = useState<TimelineEvent[]>();
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState(ALL);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_tenant_timeline", { p_tenant_id: tenant.id }).then(({ data, error }) => {
      if (cancelled) return;
      setFailed(Boolean(error));
      if (!error) setEvents(data as TimelineEvent[]);
    });
    return () => {
      cancelled = true;
    };
  }, [tenant.id, revision]);

  const kinds = (Object.keys(KIND) as TimelineEvent["kind"][]).filter((k) =>
    events?.some((e) => e.kind === k),
  );
  const chosen = kinds.find((k) => k === kind);
  return (
    <Block
      title="Zaman çizelgesi"
      icon={FileClock}
      note="Durum ve abonelik değişiklikleri, destek kayıtları, e-postalar, panel girişleri, notlar ve görevler. Son 200 olay."
      bodyClassName={blockBodyClass}
      action={
        kinds.length > 2 && (
          <Select value={chosen ?? ALL} onValueChange={setKind}>
            <SelectTrigger size="sm" aria-label="Gösterilen olaylar">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Bütün olaylar</SelectItem>
              {kinds.map((k) => (
                <SelectItem key={k} value={k}>
                  {KIND[k].title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    >
      {failed && (
        <Alert title="Zaman çizelgesi yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      {!events && !failed && (
        <p role="status" className="text-sm text-foreground-muted">
          Yükleniyor…
        </p>
      )}
      {events && (
        <ol className="flex flex-col">
          {events
            .filter((e) => !chosen || e.kind === chosen)
            .map((e, i) => (
              <Moment key={`${e.at}${e.kind}${i}`} event={e} />
            ))}
        </ol>
      )}
    </Block>
  );
}

function Moment({ event: e }: { event: TimelineEvent }) {
  const { title, icon } = KIND[e.kind];
  return (
    <li className="relative flex flex-col gap-0.5 pb-6 pl-12 before:absolute before:top-9 before:bottom-1 before:left-4 before:w-px before:bg-border last:pb-0 last:before:hidden">
      <span className="absolute top-0 left-0">
        <IconTile icon={icon} />
      </span>
      <p className="flex flex-wrap items-center gap-x-1.5 pt-1.5 text-sm font-medium">
        {e.kind === "status" && e.from && e.to ? (
          <>
            {STATUS[e.from].label}
            <ArrowRight aria-hidden className="size-3.5 text-foreground-muted" />
            <span className="sr-only">durumundan</span>
            {STATUS[e.to].label}
          </>
        ) : e.data ? (
          billingTitle(e.data)
        ) : (
          title
        )}
      </p>
      {e.until && (
        <p className="text-[0.8125rem] text-foreground-muted">
          Deneme {dateFmt.format(new Date(e.until))} tarihine kadar
        </p>
      )}
      {e.text && e.data?.type !== "transfer" && (
        <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">
          {e.ref ? (
            <Link to={`/destek/${e.ref}`} className={linkClass}>
              {e.text}
            </Link>
          ) : (
            e.text
          )}
        </p>
      )}
      <p className="text-[0.8125rem] text-foreground-muted">
        <time dateTime={e.at}>{dateTimeFmt.format(new Date(e.at))}</time>
        {e.by && `, ${e.by}`}
      </p>
    </li>
  );
}

/** Rare and heavy actions on the firm; nothing when the person may do none of them. */
export function TenantActions({ tenant }: { tenant: Tenant }) {
  const { permissions } = useHq();
  const transfer = permissions.has("hq.tenants.transfer") && tenant.status !== "anonymized";
  const anonymize = permissions.has("hq.tenants.manage") && tenant.status === "anonymization_ready";
  const demo = permissions.has("hq.tenants.manage") && ["trial", "active"].includes(tenant.status);
  if (!transfer && !anonymize && !demo) return null;
  return (
    <Block title="Yönetim işlemleri" icon={SlidersHorizontal}>
      <Rows>
        {transfer && <OwnerRow tenant={tenant} />}
        {anonymize && <AnonymizeRow tenant={tenant} />}
        {demo && <DemoDataRow tenant={tenant} />}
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
  "55000":
    "Firmanın aboneliği sürüyor. Kartla ödüyorsa Polar'da, havaleyle ödüyorsa Abonelik bölümünden sonlandırın.",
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
  active: "Ödeme kaydı olmadan aktifleştir",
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
  useAddressAction("durum", () => setOpen(true));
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
      {action === "active" && (
        <Alert tone="info" title="Havale geldiyse buradan yapmayın">
          Firma sayfasındaki{" "}
          <DialogClose asChild>
            <Link to="?bolum=abonelik" className={linkClass}>
              Abonelik bölümünden
            </Link>
          </DialogClose>{" "}
          ödemeyi girin. Buradan açılan firmanın bitiş tarihi olmaz ve bütün modüller açık kalır.
        </Alert>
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
                  ? "Örn. iş ortağı firma, ücretsiz kullanacak"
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
