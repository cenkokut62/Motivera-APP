import {
  FEATURES,
  type FeatureKey,
  PACKAGE_MODULES,
  SUBSCRIPTION_STATUS,
  featureNeeds,
  withNeeds,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  type BadgeTone,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  EmptyState,
  Fact,
  Field,
  IconTile,
  Input,
  OverviewSkeleton,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
  formatKurus,
} from "@motivera/ui";
import {
  CalendarClock,
  CalendarDays,
  CreditCard,
  Layers,
  LockOpen,
  Undo2,
  Users,
  Wallet,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { featureLabels } from "./module-select";
import { CardPayments, endCard } from "./tenant-card";
import {
  type Billing,
  type BillingCall,
  Closes,
  TransferDialog,
  dayText,
  useBillingAction,
} from "./transfer-dialog";
import { DAY, type Tenant, localDay } from "./tenants";

type Subscription = NonNullable<Billing["subscription"]>;

/** Subscription states after which nothing is paid any more. */
const ENDED = ["canceled", "unpaid", "incomplete_expired"];

/** ?bolum=abonelik — what the firm pays for, the transfers HQ entered and the modules it may use. */
export function TenantBilling({ tenant }: { tenant: Tenant }) {
  const { revision, permissions } = useHq();
  const [billing, setBilling] = useState<Billing>();
  const [failed, setFailed] = useState(false);
  const canManage = permissions.has("hq.billing.manage");

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_tenant_billing", { p_tenant_id: tenant.id }).then(({ data, error }) => {
      if (cancelled) return;
      setFailed(Boolean(error));
      if (!error) setBilling(data as Billing);
    });
    return () => {
      cancelled = true;
    };
  }, [tenant.id, revision]);

  if (!billing)
    return failed ? (
      <Alert title="Abonelik bilgisi yüklenemedi">
        Bağlantınızı kontrol edip sayfayı yenileyin.
      </Alert>
    ) : (
      <OverviewSkeleton />
    );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="flex min-w-0 flex-col gap-4">
        <Current tenant={tenant} billing={billing} canManage={canManage} />
        <CardPayments
          tenantId={tenant.id}
          onCard={billing.subscription?.provider === "polar"}
          status={billing.subscription?.status}
        />
        <Payments tenant={tenant} billing={billing} canManage={canManage} />
      </div>
      <Modules tenant={tenant} billing={billing} canManage={canManage} />
    </div>
  );
}

interface PartProps {
  tenant: Tenant;
  billing: Billing;
  canManage: boolean;
}

const daysTo = (at: string) => Math.ceil((new Date(at).getTime() - Date.now()) / DAY);
const day = (at: string) => dayText(localDay(at));

/** The words for where a transfer stands; Polar's own words serve a card subscription. */
function badgeOf(s: Subscription): { label: string; tone: BadgeTone } {
  if (s.canceling && !ENDED.includes(s.status)) return { label: "Bitecek", tone: "warning" };
  return SUBSCRIPTION_STATUS[s.status] ?? { label: s.status, tone: "neutral" };
}

function Current({ tenant, billing, canManage }: PartProps) {
  const s = billing.subscription;
  const live = s && !ENDED.includes(s.status) ? s : null;
  const transfer = live?.provider === "transfer" ? live : null;
  // Polar ends or resumes only what is paid; one with a failed payment is settled first.
  const card = live?.provider === "polar" && live.status !== "past_due" ? live : null;
  const ending = card ?? transfer;
  const [dialog, setDialog] = useState<"pay" | "edit" | "end" | "resume" | null>(null);
  const close = () => setDialog(null);
  // A card subscription bills itself; a transfer would be paid twice.
  const canPay = canManage && live?.provider !== "polar";
  const state = s && badgeOf(s);
  const over = live ? billing.employees - live.seats : 0;

  return (
    <Block
      title="Abonelik"
      icon={CreditCard}
      note={
        s
          ? s.provider === "transfer"
            ? "Havaleyle ödüyor"
            : "Kartla ödüyor, Polar üzerinden"
          : undefined
      }
      action={
        state && (
          <Badge tone={state.tone} dot>
            {state.label}
          </Badge>
        )
      }
      bodyClassName="flex flex-col gap-4 p-4 sm:p-5"
    >
      {s ? (
        <>
          <dl className="grid gap-px overflow-hidden rounded-card border border-border bg-border/70 sm:grid-cols-2">
            <Fact
              icon={Layers}
              label="Paket"
              value={s.plan ?? "Silinmiş paket"}
              note={s.interval === "year" ? "Yıllık ödeme" : "Aylık ödeme"}
            />
            <Fact
              icon={Users}
              tone={over > 0 && transfer ? "warning" : "neutral"}
              label="Çalışan hakkı"
              value={`${s.seats} kişi`}
              note={
                over > 0
                  ? `${billing.employees} çalışan var, ${over} kişi fazla`
                  : `${billing.employees} çalışan var`
              }
            />
          </dl>
          {s.ends_at && <Period sub={s} ends={s.ends_at} />}
        </>
      ) : (
        <EmptyState
          illustration="inbox"
          title={tenant.status === "active" ? "Ödeme kaydı yok" : "Henüz abonelik yok"}
          description={
            tenant.status === "active"
              ? "Firma elle aktifleştirildi: bitiş tarihi yok ve bütün modüller açık. Havalesini girince paketi ve bitiş tarihi belli olur."
              : "Firma kartla kendi panelinden öder. Havale gönderdiyse ödemeyi buradan girin."
          }
        />
      )}
      {canManage && card && ["active", "trialing"].includes(card.status) && (
        <div className="border-t border-border/70 pt-4">
          <Button variant="secondary" onClick={() => setDialog(card.canceling ? "resume" : "end")}>
            {card.canceling ? <Undo2 /> : <CalendarClock />}
            {card.canceling ? "İptali geri al" : "Dönem sonunda iptal et"}
          </Button>
        </div>
      )}
      {canPay && (
        <div className="flex flex-wrap gap-2 border-t border-border/70 pt-4">
          <Button onClick={() => setDialog("pay")}>
            <Wallet />
            Havale ödemesi gir
          </Button>
          {transfer && (
            <Button variant="secondary" onClick={() => setDialog("edit")}>
              Aboneliği düzenle
            </Button>
          )}
          {transfer?.status === "active" && (
            <Button
              variant="ghost"
              onClick={() => setDialog(transfer.canceling ? "resume" : "end")}
            >
              {transfer.canceling ? "Bitişi geri al" : "Dönem sonunda bitir"}
            </Button>
          )}
        </div>
      )}
      {dialog === "pay" && <TransferDialog tenant={tenant} billing={billing} onClose={close} />}
      {dialog === "edit" && transfer && (
        <EditDialog tenant={tenant} billing={billing} sub={transfer} onClose={close} />
      )}
      {(dialog === "end" || dialog === "resume") && ending?.ends_at && (
        <ReasonDialog
          title={
            dialog === "end"
              ? `${tenant.name} aboneliği dönem sonunda bitsin mi?`
              : `${tenant.name} aboneliği devam etsin mi?`
          }
          icon={dialog === "end" ? <CalendarClock /> : <Undo2 />}
          tone={dialog === "end" ? "danger" : "primary"}
          points={
            card
              ? dialog === "end"
                ? [
                    `Firma ${day(ending.ends_at)} gününe kadar çalışmaya devam eder, kartından yeni ödeme alınmaz.`,
                    "Dönem bitince hesap kilitlenir, ekibi giriş yapamaz. Veriler silinmez.",
                    "Para iadesi yapılmaz. İade gerekiyorsa Polar ekranından ayrıca verilir.",
                    "Dönem bitene kadar geri alabilirsiniz.",
                  ]
                : [
                    `Abonelik kesintisiz sürer, ${day(ending.ends_at)} günü kartından yeniden ödeme alınır.`,
                    "İptali firma kendisi istediyse önce onunla görüşün.",
                  ]
              : dialog === "end"
                ? [
                    `Firma ${day(ending.ends_at)} günü sonuna kadar çalışmaya devam eder.`,
                    "Ertesi gün hesap 7 günlük ek süre olmadan kilitlenir. Veriler silinmez.",
                    "Hatırlatma e-postaları durur. O güne kadar geri alabilirsiniz.",
                  ]
                : [
                    `Ödenmiş dönem ${day(ending.ends_at)} gününe kadar sürer.`,
                    "Hatırlatmalar yeniden başlar, ödeme gelmezse 7 günlük ek süre uygulanır.",
                  ]
          }
          placeholder={
            dialog === "end"
              ? "Örn. firma sözleşmeyi yenilemeyeceğini yazdı"
              : "Örn. firma vazgeçti, devam ediyor"
          }
          confirmLabel={
            dialog === "resume"
              ? "Aboneliği sürdür"
              : card
                ? "Dönem sonunda iptal et"
                : "Dönem sonunda bitir"
          }
          fn={card ? endCard : "hq_end_transfer"}
          args={(reason) => ({ p_tenant_id: tenant.id, p_end: dialog === "end", p_reason: reason })}
          done={dialog === "end" ? "Abonelik dönem sonunda bitecek" : "Abonelik devam ediyor"}
          onClose={close}
        />
      )}
    </Block>
  );
}

/** How far the paid period is, in words and as a bar. */
function Period({ sub: s, ends }: { sub: Subscription; ends: string }) {
  const left = daysTo(ends);
  const ended = ENDED.includes(s.status);
  const late = s.status === "past_due";
  const [title, text] = ended
    ? [`${day(ends)} günü bitti`, "Yeni ödeme girilince firma yeniden açılır."]
    : late && s.locks_at
      ? [
          `${Math.max(daysTo(s.locks_at), 0)} gün sonra kilitlenir`,
          `Dönem ${day(ends)} günü bitti. Ödeme girilmezse hesap ${day(s.locks_at)} günü kilitlenir.`,
        ]
      : late
        ? [
            "Kart ödemesi alınamadı",
            "Firma çalışmaya devam ediyor. Nedeni kart ödemelerinde yazar.",
          ]
        : [
            left > 0 ? `${left} gün kaldı` : "Bugün bitiyor",
            s.canceling
              ? `${day(ends)} günü sona erer, yenilenmez.`
              : s.provider === "transfer"
                ? `Son gün ${day(ends)}. Firma sahibine 14, 7 ve 1 gün kala e-posta gider.`
                : `Sonraki kart ödemesi ${day(ends)}.`,
          ];
  const total = s.interval === "year" ? 365 : 30;
  const part = ended || late ? 0 : Math.min(Math.max(left / total, 0), 1);
  const warn = late || (!ended && (left <= 14 || s.canceling) && s.provider === "transfer");
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-card border px-4 py-3.5",
        warn ? "border-warning/30 bg-warning/[0.06]" : "border-border bg-surface",
      )}
    >
      <div className="flex items-start gap-3">
        <IconTile icon={CalendarDays} tone={warn ? "warning" : "neutral"} />
        <div className="min-w-0">
          <p className="font-heading text-base font-semibold tabular-nums">{title}</p>
          <p className="text-[0.8125rem] text-foreground-muted">{text}</p>
        </div>
      </div>
      {!ended && !late && (
        <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <span
            className={cn("block h-full rounded-full", warn ? "bg-warning" : "bg-foreground")}
            style={{ width: `${part * 100}%` }}
          />
        </span>
      )}
    </div>
  );
}

function Payments({ tenant, billing, canManage }: PartProps) {
  const [voiding, setVoiding] = useState<Billing["payments"][number] | null>(null);
  const { payments } = billing;
  const latest = payments.find((p) => !p.voided_at);
  if (payments.length === 0) return null;
  return (
    <Block title="Havale ödemeleri" icon={Wallet} note="HQ ekibinin girdiği ödemeler.">
      <Rows>
        {payments.map((p) => (
          <Row
            key={p.id}
            lead={
              <IconTile
                icon={p.voided_at ? Undo2 : Wallet}
                tone={p.voided_at ? "neutral" : "success"}
              />
            }
            title={
              <span
                className={cn("tabular-nums", p.voided_at && "text-foreground-muted line-through")}
              >
                {formatKurus(p.amount)}
              </span>
            }
            detail={
              <>
                <span className="block">
                  {p.plan}, {p.seats} çalışan, {dayText(p.from_on)} – {dayText(p.until_on)}
                </span>
                <span className="block">
                  {dayText(p.paid_on)} günü geldi{p.by && `, ${p.by} girdi`}
                  {p.note && `. ${p.note}`}
                </span>
                {p.voided_at && (
                  <span className="block">
                    {day(p.voided_at)} günü geri alındı{p.voided_by && ` (${p.voided_by})`}
                    {p.void_reason && `: ${p.void_reason}`}
                  </span>
                )}
              </>
            }
          >
            {p.voided_at ? (
              <Badge>Geri alındı</Badge>
            ) : (
              canManage &&
              p === latest && (
                <Button size="sm" variant="ghost" onClick={() => setVoiding(p)}>
                  <Undo2 />
                  Geri al
                </Button>
              )
            )}
          </Row>
        ))}
      </Rows>
      {voiding && (
        <ReasonDialog
          title={`${formatKurus(voiding.amount)} tutarındaki ödeme geri alınsın mı?`}
          description="Yanlış girilen kayıt için kullanın. Para iadesi yapmaz."
          icon={<Undo2 />}
          points={
            billing.subscription?.provider === "polar"
              ? ["Kayıt geri alındı olarak işaretlenir.", "Firmanın kart aboneliği değişmez."]
              : [
                  "Paket, çalışan sayısı ve bitiş tarihi bu ödemeden önceki haline döner. Sonradan yapılan düzenlemeler de geri alınır.",
                  "Firma bu ödemeyle açıldıysa önceki durumuna döner, ekibi giriş yapamayabilir.",
                  "Kayıt silinmez, geri alındı olarak listede kalır.",
                ]
          }
          placeholder="Örn. havale başka firmaya aitmiş"
          confirmLabel="Ödemeyi geri al"
          fn="hq_void_transfer"
          args={(reason) => ({ p_payment_id: voiding.id, p_reason: reason })}
          done={`${tenant.name}: ödeme geri alındı`}
          onClose={() => setVoiding(null)}
        />
      )}
    </Block>
  );
}

function Modules({ tenant, billing, canManage }: PartProps) {
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState<FeatureKey[] | null>(null);
  const open = new Set(billing.open);
  const extras = new Map(billing.extras.map((x) => [x.feature, x]));
  const allOpen = PACKAGE_MODULES.every((m) => m.features.every((f) => open.has(f)));
  return (
    <Block
      title="Modüller"
      icon={Layers}
      note={
        allOpen && extras.size === 0
          ? "Firma bütün modülleri kullanabiliyor."
          : "Paketin içindekiler ve bu firmaya ayrıca açtıklarınız."
      }
      action={
        canManage &&
        !allOpen && (
          <Button size="sm" variant="secondary" onClick={() => setOpening(true)}>
            <LockOpen />
            Ek modül aç
          </Button>
        )
      }
    >
      <Rows>
        {PACKAGE_MODULES.map((m) => {
          const on = m.features.filter((f) => open.has(f));
          const own = m.features.filter((f) => extras.has(f));
          return (
            <Row
              key={m.key}
              title={m.label}
              detail={
                <>
                  {m.features.length > 1 && on.length > 0 && on.length < m.features.length && (
                    <span className="block">Açık olanlar: {featureLabels(on)}</span>
                  )}
                  {own.map((f) => {
                    const x = extras.get(f)!;
                    return (
                      <span key={f} className="block">
                        {FEATURES[f].label}:{" "}
                        {x.ends_at ? `${day(x.ends_at)} gününe kadar` : "süresiz"}
                        {x.by && `, ${x.by} açtı`}. {x.reason}
                      </span>
                    );
                  })}
                </>
              }
            >
              <Badge tone={own.length > 0 ? "accent" : on.length > 0 ? "success" : "neutral"}>
                {own.length > 0
                  ? "Ek olarak açık"
                  : on.length === 0
                    ? "Kapalı"
                    : on.length < m.features.length
                      ? "Kısmen açık"
                      : "Açık"}
              </Badge>
              {canManage && own.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${m.label}: ek modülü kapat`}
                  onClick={() =>
                    // Closing the flows closes the extra modules that run on them.
                    setClosing([
                      ...own,
                      ...billing.extras
                        .map((x) => x.feature)
                        .filter(
                          (f) => !own.includes(f) && featureNeeds(f).some((n) => own.includes(n)),
                        ),
                    ])
                  }
                >
                  Kapat
                </Button>
              )}
            </Row>
          );
        })}
      </Rows>
      {opening && (
        <OpenDialog tenant={tenant} billing={billing} onClose={() => setOpening(false)} />
      )}
      {closing && (
        <ReasonDialog
          title={`${featureLabels(closing)} kapatılsın mı?`}
          points={[
            "Pakette yoksa firmanın menüsünden hemen kalkar.",
            "Girilen veriler silinmez, yeniden açınca yerinde olur.",
          ]}
          placeholder="Örn. deneme süresi bitti, firma almak istemedi"
          confirmLabel="Ek modülü kapat"
          fn="hq_close_features"
          args={(reason) => ({ p_tenant_id: tenant.id, p_features: closing, p_reason: reason })}
          done={`${tenant.name}: ek modül kapatıldı`}
          onClose={() => setClosing(null)}
        />
      )}
    </Block>
  );
}

const reasonError = (reason: string) =>
  reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined;

function ReasonField({
  value,
  onChange,
  error,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder: string;
}) {
  return (
    <Field label="Gerekçe" error={error} hint="Zaman çizelgesinde kalır. Kişi adı yazmayın.">
      {(p) => (
        <Textarea
          {...p}
          rows={2}
          maxLength={300}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** A billing decision: what happens, why, then the change. */
function ReasonDialog({
  placeholder,
  fn,
  args,
  done,
  onClose,
  ...dialog
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  points: string[];
  tone?: "danger" | "primary";
  confirmLabel: string;
  placeholder: string;
  fn: BillingCall;
  args: (reason: string) => Record<string, unknown>;
  done: string;
  onClose: () => void;
}) {
  const { busy, run } = useBillingAction();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [alert, setAlert] = useState<string | null>(null);

  async function confirm() {
    const wrong = reasonError(reason);
    setError(wrong);
    if (wrong) return;
    const failure = await run(fn, args(reason.trim()), done);
    if (failure) setAlert(failure);
    else onClose();
  }
  return (
    <ConfirmDialog
      {...dialog}
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      busy={busy}
      onConfirm={() => void confirm()}
    >
      {alert && <Alert>{alert}</Alert>}
      <ReasonField value={reason} onChange={setReason} error={error} placeholder={placeholder} />
    </ConfirmDialog>
  );
}

/** Package, headcount or end date without a payment. */
function EditDialog({
  tenant,
  billing,
  sub,
  onClose,
}: {
  tenant: Tenant;
  billing: Billing;
  sub: Subscription;
  onClose: () => void;
}) {
  const { busy, run } = useBillingAction();
  const plans = billing.plans.filter((p) => p.active || p.id === sub.plan_id);
  const today = localDay(new Date().toISOString());
  const [planId, setPlanId] = useState(sub.plan_id ?? "");
  const [seats, setSeats] = useState(String(sub.seats));
  const [until, setUntil] = useState(sub.ends_at ? localDay(sub.ends_at) : today);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const plan = plans.find((p) => p.id === planId);
  const closes = plan
    ? billing.open.filter(
        (f) => !plan.features.includes(f) && !billing.extras.some((x) => x.feature === f),
      )
    : [];

  async function save() {
    const count = Number(seats);
    const next = {
      plan: plan ? undefined : "Paket seçin",
      seats:
        Number.isInteger(count) && count >= (plan?.min_seats ?? 1)
          ? undefined
          : `En az ${plan?.min_seats ?? 1} çalışan girin`,
      until: until >= today ? undefined : "Bugün veya sonrası bir gün seçin",
      reason: reasonError(reason),
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const failure = await run(
      "hq_edit_transfer",
      {
        p_tenant_id: tenant.id,
        p_plan_id: planId,
        p_seats: count,
        p_until: until,
        p_reason: reason.trim(),
      },
      `${tenant.name}: abonelik güncellendi`,
    );
    if (failure) setAlert(failure);
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={CreditCard}
        title="Aboneliği düzenle"
        description="Ödeme girmeden paketi, çalışan hakkını veya son günü değiştirir."
        className="max-w-lg"
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">Vazgeç</Button>
            </DialogClose>
            <Button disabled={busy} onClick={() => void save()}>
              {busy ? "Kaydediliyor…" : "Değişikliği kaydet"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <Field label="Paket" error={errors.plan}>
          {(p) => (
            <Select value={planId} onValueChange={setPlanId}>
              <SelectTrigger {...p}>
                <SelectValue placeholder="Paket seçin" />
              </SelectTrigger>
              <SelectContent>
                {plans.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Çalışan hakkı"
            error={errors.seats}
            hint={`Şu an ${billing.employees} çalışan var`}
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                inputMode="numeric"
                min={plan?.min_seats ?? 1}
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
              />
            )}
          </Field>
          <Field label="Son gün" error={errors.until} hint="Seçilen günün sonunda biter.">
            {(p) => (
              <Input
                {...p}
                type="date"
                min={today}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            )}
          </Field>
        </div>
        {closes.length > 0 && <Closes features={closes} />}
        <ReasonField
          value={reason}
          onChange={setReason}
          error={errors.reason}
          placeholder="Örn. ödeme cuma günü gelecek, bir hafta uzatıldı"
        />
      </DialogContent>
    </Dialog>
  );
}

function OpenDialog({
  tenant,
  billing,
  onClose,
}: {
  tenant: Tenant;
  billing: Billing;
  onClose: () => void;
}) {
  const { busy, run } = useBillingAction();
  const today = localDay(new Date().toISOString());
  const [chosen, setChosen] = useState<FeatureKey[]>([]);
  const [limited, setLimited] = useState("limited");
  const [until, setUntil] = useState(() => localDay(new Date(Date.now() + 30 * DAY).toISOString()));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const closed = (f: FeatureKey) => !billing.open.includes(f);
  // What a module stands on comes with it, unless the firm has it already.
  const toggle = (f: FeatureKey, on: boolean) =>
    setChosen((c) =>
      on
        ? withNeeds([...c, f]).filter(closed)
        : c.filter((x) => x !== f && !featureNeeds(x).includes(f)),
    );

  async function save() {
    const next = {
      chosen: chosen.length > 0 ? undefined : "En az bir modül seçin",
      until:
        limited === "always" || until >= today ? undefined : "Bugün veya sonrası bir gün seçin",
      reason: reasonError(reason),
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const failure = await run(
      "hq_open_features",
      {
        p_tenant_id: tenant.id,
        p_features: chosen,
        p_until: limited === "always" ? null : until,
        p_reason: reason.trim(),
      },
      `${tenant.name}: ${featureLabels(chosen)} açıldı`,
    );
    if (failure) setAlert(failure);
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={LockOpen}
        title="Ek modül aç"
        description="Paketi değiştirmeden yalnızca bu firmaya açılır. Ücrete eklenmez."
        className="max-w-xl"
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary">Vazgeç</Button>
            </DialogClose>
            <Button disabled={busy} onClick={() => void save()}>
              {busy
                ? "Açılıyor…"
                : chosen.length > 1
                  ? `${chosen.length} özelliği aç`
                  : "Modülü aç"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Firmada kapalı olanlar</legend>
          <div className="rounded-card border border-border p-1">
            {PACKAGE_MODULES.flatMap((m) => m.features)
              .filter(closed)
              .map((f) => (
                <label
                  key={f}
                  className="flex cursor-pointer items-start gap-3 rounded-control px-3 py-2.5 hover:bg-surface-muted"
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={chosen.includes(f)}
                    onCheckedChange={(v) => toggle(f, v === true)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{FEATURES[f].label}</span>
                    <span className="block text-[0.8125rem] text-foreground-muted">
                      {FEATURES[f].description}
                    </span>
                  </span>
                </label>
              ))}
          </div>
          {errors.chosen && (
            <p role="alert" className="text-[0.8125rem] font-medium text-danger">
              {errors.chosen}
            </p>
          )}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ne kadar açık kalsın">
            {(p) => (
              <Select value={limited} onValueChange={setLimited}>
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="limited">Bir tarihe kadar</SelectItem>
                  <SelectItem value="always">Ben kapatana kadar</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
          {limited === "limited" && (
            <Field label="Son gün" error={errors.until} hint="Günün sonunda kendiliğinden kapanır.">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={today}
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              )}
            </Field>
          )}
        </div>
        <ReasonField
          value={reason}
          onChange={setReason}
          error={errors.reason}
          placeholder="Örn. satın almadan önce bir ay denemek istiyorlar"
        />
      </DialogContent>
    </Dialog>
  );
}
