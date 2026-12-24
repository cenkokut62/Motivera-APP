import {
  type FeatureKey,
  TRANSFER_GRACE_DAYS,
  couponText,
  lastPaidDay,
  parseTl,
  tlText,
  transferAmount,
  transferDiscount,
} from "@motivera/shared";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  formatKurus,
  toast,
} from "@motivera/ui";
import { Check, Wallet } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { featureLabels } from "./module-select";
import type { TenantCoupon } from "./tenant-coupon";
import { DAY, STATUS, type Tenant, localDay } from "./tenants";

/** Answer of private.hq_tenant_billing. Days are yyyy-mm-dd, amounts in kuruş. */
export interface Billing {
  subscription: {
    provider: "polar" | "transfer";
    plan_id: string | null;
    plan: string | null;
    interval: "month" | "year";
    seats: number;
    status: string;
    ends_at: string | null;
    canceling: boolean;
    locks_at: string | null;
  } | null;
  /** Staff who have not left. */
  employees: number;
  /** First day the next transfer pays for. */
  next_from: string;
  payments: {
    id: string;
    amount: number;
    paid_on: string;
    plan: string;
    seats: number;
    from_on: string;
    until_on: string;
    note: string | null;
    by: string | null;
    voided_at: string | null;
    voided_by: string | null;
    void_reason: string | null;
  }[];
  extras: { feature: FeatureKey; reason: string; ends_at: string | null; by: string | null }[];
  open: FeatureKey[];
  plans: {
    id: string;
    name: string;
    monthly_price: number;
    yearly_price: number;
    min_seats: number;
    features: FeatureKey[];
    active: boolean;
  }[];
}

const dayFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeZone: "UTC" });
/** "2027-01-23" as "23 Ocak 2027". */
export const dayText = (day: string) => dayFmt.format(new Date(day));

const ERRORS: Record<string, string> = {
  "42501": "Bu işlem için yetkiniz yok.",
  "22023":
    "Girilen bilgilerden biri kabul edilmedi. Tarihleri, çalışan sayısını ve gerekçeyi kontrol edin.",
  "23514":
    "İzin, avans ve masraf, talep ve onay akışları olmadan çalışmaz. Akışlar en az onlar kadar açık kalmalı.",
  "40001": "Dönem bu arada değişmiş. Pencereyi kapatıp tekrar açın.",
  "55000": "Abonelik bu arada değişmiş. Sayfayı yenileyip tekrar deneyin.",
  // Card subscriptions, from the BFF (tenant-card.tsx).
  changed: "Abonelik bu arada değişmiş. Sayfayı yenileyip tekrar deneyin.",
  forbidden: "Bu işlem için yetkiniz yok.",
  validation: "Gerekçeyi kontrol edin: 3 ile 300 karakter arasında olmalı.",
  unavailable: "Kart ödemeleri henüz bağlı değil (Polar anahtarı eksik).",
  polar: "Polar değişikliği yapmadı, abonelik aynı kaldı. Biraz sonra tekrar deneyin.",
  polar_unknown:
    "Polar'dan yanıt alınamadı, değişikliğin yapılıp yapılmadığı belli değil. Tekrar denemeden önce sayfayı yenileyip aboneliğin durumuna bakın.",
  polar_scope: "Polar anahtarının bu işleme izni yok, abonelik aynı kaldı.",
  not_logged:
    "Polar değişikliği yaptı ama gerekçe zaman çizelgesine yazılamadı. İşlemi tekrarlamayın, gerekçeyi firmanın notlarına ekleyin.",
  coupon_unfit:
    "Bu kupon arşivlenmiş ya da firmanın ödeme dönemine uymuyor. Sayfayı yenileyip başka bir kupon seçin.",
  coupon_half:
    "Polar indirimi değiştirdi ama buraya kaydedilemedi. Aynı işlemi tekrar yapın, indirim iki kez uygulanmaz.",
  coupon_failed: "Kupon kaydedilemedi, hiçbir şey değişmedi. Biraz sonra tekrar deneyin.",
};

/** A billing change that is not a database function; answers like one. */
type Send = (args: Record<string, unknown>) => Promise<{ error: { code: string } | null }>;
export type BillingCall = string | Send;

/** One billing change; the page reloads after it. Returns the message to show when it failed. */
export function useBillingAction() {
  const { refresh } = useHq();
  const [busy, setBusy] = useState(false);
  async function run(fn: BillingCall, args: Record<string, unknown>, done: string) {
    setBusy(true);
    const { error } = await (typeof fn === "string" ? supabase.rpc(fn, args) : fn(args));
    setBusy(false);
    if (error?.code === "not_logged") refresh();
    if (error)
      return ERRORS[error.code] ?? "Kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.";
    refresh();
    toast.success(done);
    return null;
  }
  return { busy, run };
}

/** Modules the firm uses today and the chosen package lacks. */
export function Closes({ features }: { features: FeatureKey[] }) {
  return (
    <Alert tone="info" title={`${features.length} özellik kapanacak`}>
      {featureLabels(features)}. Bu pakette yok, firmanın menüsünden kalkar. Veriler silinmez.
    </Alert>
  );
}

const PERIODS = { "1": "1 ay", "3": "3 ay", "6": "6 ay", "12": "1 yıl", other: "Başka bir gün" };
const STEPS = ["Paket ve dönem", "Ödeme", "Kontrol"];

/** Enters a transfer that arrived, in three steps; nothing is saved before the last one. */
export function TransferDialog({
  tenant,
  billing,
  coupon,
  onClose,
}: {
  tenant: Tenant;
  billing: Billing;
  coupon: TenantCoupon | null;
  onClose: () => void;
}) {
  const { busy, run } = useBillingAction();
  const sub = billing.subscription;
  const plans = billing.plans.filter((p) => p.active || p.id === sub?.plan_id);
  const first = plans.find((p) => p.id === sub?.plan_id) ?? plans[0];
  const today = localDay(new Date().toISOString());
  const from = billing.next_from;

  const [step, setStep] = useState(0);
  const [planId, setPlanId] = useState(first?.id ?? "");
  const [seats, setSeats] = useState(() =>
    String(Math.max(billing.employees, sub?.seats ?? 1, first?.min_seats ?? 1)),
  );
  const [period, setPeriod] = useState<keyof typeof PERIODS>(
    sub?.interval === "month" ? "1" : "12",
  );
  const [otherDay, setOtherDay] = useState("");
  // null: the price of the package, until somebody types another amount.
  const [typed, setTyped] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [alert, setAlert] = useState<string | null>(null);

  // A new step starts at its top, also for the keyboard and a screen reader.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (step > 0) heading.current?.focus();
  }, [step]);

  const plan = plans.find((p) => p.id === planId);
  const count = Number(seats);
  const minSeats = Math.max(plan?.min_seats ?? 1, billing.employees);
  const months = period === "other" ? null : Number(period);
  const until = months ? lastPaidDay(from, months) : otherDay;
  const price =
    plan && months && Number.isInteger(count)
      ? transferAmount(
          { monthlyPrice: plan.monthly_price, yearlyPrice: plan.yearly_price },
          count,
          months,
        )
      : null;
  const discount = coupon && price && months ? transferDiscount(coupon, price, months, from) : 0;
  const expected = price && price - discount;
  const amountText = typed ?? (expected ? tlText(expected) : "");
  const amount = parseTl(amountText);
  const closes = plan
    ? billing.open.filter(
        (f) => !plan.features.includes(f) && !billing.extras.some((x) => x.feature === f),
      )
    : [];

  function check(at: number) {
    const next: typeof errors =
      at === 0
        ? {
            plan: plan ? undefined : "Paket seçin",
            seats:
              plan && Number.isInteger(count) && count >= minSeats && count <= 100_000
                ? undefined
                : `En az ${minSeats} çalışan girin`,
            until:
              until && until >= from && until >= today
                ? undefined
                : `${dayText(from > today ? from : today)} veya sonrası bir gün seçin`,
          }
        : {
            amount: amount > 0 ? undefined : "Gelen tutarı girin, örn. 12.500,00",
            paidOn:
              paidOn && paidOn <= today && Date.parse(today) - Date.parse(paidOn) <= 366 * DAY
                ? undefined
                : "Son bir yıl içinde, bugün veya öncesi bir gün seçin",
          };
    setErrors(next);
    return !Object.values(next).some(Boolean);
  }

  async function next() {
    if (step < 2) return check(step) && setStep(step + 1);
    const failure = await run(
      "hq_record_transfer",
      {
        p_tenant_id: tenant.id,
        p_plan_id: planId,
        p_seats: count,
        p_interval: period === "12" ? "year" : "month",
        p_from: from,
        p_until: until,
        p_amount: amount,
        p_paid_on: paidOn,
        p_note: note.trim() || null,
      },
      `${tenant.name}: ödeme girildi, ${dayText(until)} gününe kadar açık`,
    );
    if (failure) setAlert(failure);
    else onClose();
  }

  if (!first)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent icon={Wallet} title="Havale ödemesi gir">
          <Alert tone="info" title="Satışta paket yok">
            Önce Paketler sayfasında bir paket oluşturun, ödeme bir pakete bağlanır.
          </Alert>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={Wallet}
        title="Havale ödemesi gir"
        description={`${tenant.name} için banka hesabına gelen ödeme`}
        className="max-w-xl"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => (step === 0 ? onClose() : setStep(step - 1))}
            >
              {step === 0 ? "Vazgeç" : "Geri"}
            </Button>
            <Button disabled={busy} onClick={() => void next()}>
              {busy ? "Kaydediliyor…" : step === 2 ? "Ödemeyi kaydet" : "Devam et"}
            </Button>
          </>
        }
      >
        <Steps at={step} />
        <h3 ref={heading} tabIndex={-1} className="sr-only">
          {step + 1}. adım: {STEPS[step]}
        </h3>
        {alert && <Alert>{alert}</Alert>}

        {step === 0 && (
          <>
            <div role="radiogroup" aria-label="Paket" className="flex flex-col gap-2">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={p.id === planId}
                  onClick={() => {
                    setPlanId(p.id);
                    if (count < p.min_seats) setSeats(String(p.min_seats));
                  }}
                  className={cn(
                    "flex items-center justify-between gap-4 rounded-card border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    p.id === planId
                      ? "border-primary bg-surface"
                      : "border-border hover:border-border-strong/60",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-heading font-semibold">{p.name}</span>
                    <span className="block text-[0.8125rem] text-foreground-muted">
                      En az {p.min_seats} çalışan{!p.active && ", artık satılmıyor"}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[0.8125rem] text-foreground-muted tabular-nums">
                    <span className="block">Ay {formatKurus(p.monthly_price)}</span>
                    <span className="block">Yıl {formatKurus(p.yearly_price)}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Çalışan sayısı"
                error={errors.seats}
                hint={`Şu an ${billing.employees} çalışan var, daha azı girilemez`}
              >
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    inputMode="numeric"
                    min={minSeats}
                    value={seats}
                    onChange={(e) => setSeats(e.target.value)}
                  />
                )}
              </Field>
              <Field
                label="Ödenen süre"
                hint={
                  until ? `${dayText(from)} – ${dayText(until)}` : `${dayText(from)} günü başlar`
                }
              >
                {(p) => (
                  <Select
                    value={period}
                    onValueChange={(v) => setPeriod(v as keyof typeof PERIODS)}
                  >
                    <SelectTrigger {...p}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["1", "3", "6", "12", "other"] as const).map((k) => (
                        <SelectItem key={k} value={k}>
                          {PERIODS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
            {period === "other" && (
              <Field label="Son gün" error={errors.until} hint="Seçilen günün sonunda biter.">
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    min={from > today ? from : today}
                    value={otherDay}
                    onChange={(e) => setOtherDay(e.target.value)}
                  />
                )}
              </Field>
            )}
            {closes.length > 0 && <Closes features={closes} />}
          </>
        )}

        {step === 1 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Gelen tutar (TL)"
                error={errors.amount}
                hint={
                  expected
                    ? discount
                      ? `${formatKurus(price!)} yerine kuponla ${formatKurus(expected)}`
                      : `Paket fiyatına göre ${formatKurus(expected)}`
                    : "Bu süre için hazır fiyat yok"
                }
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="decimal"
                    autoComplete="off"
                    value={amountText}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Hesaba geldiği gün" error={errors.paidOn}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    max={today}
                    value={paidOn}
                    onChange={(e) => setPaidOn(e.target.value)}
                  />
                )}
              </Field>
            </div>
            {coupon && (discount > 0 || !months) && (
              <Alert tone="info" title={`${coupon.name} kuponu var: ${couponText(coupon)}`}>
                {discount
                  ? `Tutardan ${formatKurus(discount)} düşüldü.`
                  : "Bu süre için hazır fiyat yok, indirimi tutara siz yansıtın."}{" "}
                {coupon.duration === "once"
                  ? "Kupon bu ödemeyle biter."
                  : coupon.state === "waiting" && "Kuponun süresi bu ödemenin ilk günü başlar."}
              </Alert>
            )}
            {expected !== null && amount > 0 && amount !== expected && (
              <Alert
                tone="info"
                title={discount ? "Tutar kuponlu fiyattan farklı" : "Tutar paket fiyatından farklı"}
              >
                {formatKurus(Math.abs(amount - expected))} {amount < expected ? "eksik" : "fazla"}.
                Anlaşmanız böyleyse devam edebilirsiniz.
              </Alert>
            )}
            <Field
              label="Açıklama (isteğe bağlı)"
              hint="Dekont numarası gibi. Kişi adı ve hesap numarası yazmayın."
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  autoComplete="off"
                  placeholder="Örn. dekont no 4821"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
          </>
        )}

        {step === 2 && plan && (
          <>
            <div className="flex flex-col gap-1 rounded-card border border-border bg-surface px-4 py-4">
              <span className="text-[0.8125rem] text-foreground-muted">Gelen ödeme</span>
              <span className="font-heading text-[1.75rem] leading-tight font-semibold tabular-nums">
                {formatKurus(amount)}
              </span>
              <dl className="mt-3 flex flex-col divide-y divide-border/70 border-t border-border/70 text-sm">
                <Line label="Paket">{plan.name}</Line>
                <Line label="Çalışan hakkı">{count} kişi</Line>
                <Line label="Ödenen dönem">
                  {dayText(from)} – {dayText(until)}
                </Line>
                {coupon && (discount > 0 || !months) && (
                  <Line label="İndirim kuponu">
                    {coupon.name} (%{coupon.percent})
                  </Line>
                )}
                <Line label="Hesaba geldiği gün">{dayText(paidOn)}</Line>
                {note.trim() && <Line label="Açıklama">{note.trim()}</Line>}
              </dl>
            </div>
            <ol className="flex flex-col">
              {[
                tenant.status === "active"
                  ? "Firma kesintisiz çalışmaya devam eder."
                  : `Firma ${STATUS[tenant.status].label.toLocaleLowerCase("tr-TR")} durumundan çıkar, ekibi hemen girebilir.`,
                ...(from > today && (planId !== sub?.plan_id || count !== sub.seats)
                  ? ["Yeni paket ve çalışan hakkı, dönem başlamadan hemen geçerli olur."]
                  : []),
                `Son gün ${dayText(until)}. Sahibine 14, 7 ve 1 gün kala e-posta gider.`,
                `Yeni ödeme girilmezse ${dayText(
                  new Date(Date.parse(until) + TRANSFER_GRACE_DAYS * DAY)
                    .toISOString()
                    .slice(0, 10),
                )} günü sonunda hesap kilitlenir. Veriler silinmez.`,
              ].map((text) => (
                <li
                  key={text}
                  className="relative pb-3.5 pl-6 text-sm before:absolute before:top-[0.45rem] before:left-0.5 before:size-2 before:rounded-full before:bg-foreground after:absolute after:top-5 after:bottom-0 after:left-[0.3125rem] after:w-px after:bg-border last:pb-0 last:after:hidden"
                >
                  {text}
                </li>
              ))}
            </ol>
            {closes.length > 0 && <Closes features={closes} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-foreground-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Steps({ at }: { at: number }) {
  return (
    <ol aria-label="Adımlar" className="grid grid-cols-3 gap-2">
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === at ? "step" : undefined}
          className="flex min-w-0 flex-col gap-2"
        >
          <span
            aria-hidden
            className={cn(
              "h-1 rounded-full transition-colors motion-reduce:transition-none",
              i <= at ? "bg-primary" : "bg-foreground/10",
            )}
          />
          <span
            className={cn(
              "flex items-center gap-1.5 text-[0.8125rem]",
              i === at ? "font-medium" : "text-foreground-muted",
            )}
          >
            {i < at && <Check aria-hidden className="size-3.5 shrink-0" />}
            {s}
            {i < at && <span className="sr-only">(tamamlandı)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
