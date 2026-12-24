import { CreditCard, Tag } from "@motivera/ui/icons";
import {
  type CouponTerms,
  type PlanRecord,
  SUBSCRIPTION_STATUS,
  couponFits,
  couponText,
  planFromRecord,
  withCoupon,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Field,
  Input,
  Page,
  PlanContents,
  cn,
  formatKurus,
  Block,
  blockBodyClass,
} from "@motivera/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { bffPost, supabase } from "../lib/supabase";

interface Subscription {
  /** transfer: HQ enters what arrives at the bank. */
  provider: "polar" | "transfer";
  planName: string;
  interval: "month" | "year";
  seats: number;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** transfer: when the account locks after an unpaid period. */
  locksAt: string | null;
}

/** Answer of private.my_coupon: the discount Motivera gave this firm. Days are yyyy-mm-dd. */
interface Coupon extends CouponTerms {
  name: string;
  state: "waiting" | "card" | "transfer";
  since: string | null;
  /** First day without it. */
  until: string | null;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

type Plan = ReturnType<typeof planFromRecord>;

const ENDED = ["canceled", "unpaid", "incomplete_expired"];

const ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  403: "Aboneliği yalnızca Firma Sahibi yönetebilir.",
  404: "Bu paket artık sunulmuyor. Sayfayı yenileyin.",
  409: "Firmanızın zaten bir aboneliği var. Değişiklik için aboneliği yönetin.",
  502: "Ödeme sayfası açılamadı. Biraz sonra tekrar deneyin.",
  503: "Ödeme altyapısı şu an kullanılamıyor.",
};

async function post<T>(path: string, body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<T & { error?: string; minSeats?: number }>(path, body, data.session?.access_token);
}

/** /:slug/abonelik — the owner's subscription: pick a package and pay (Polar), or manage it. */
export function BillingPage() {
  const panel = usePanel();
  const [params, setParams] = useSearchParams();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [sub, setSub] = useState<Subscription | null | undefined>();
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!panel.isOwner) return;
    let cancelled = false;
    void (async () => {
      const [p, s, k] = await Promise.all([
        // "*": this page must also open in the minutes between a deploy and its migration.
        supabase.from("plans").select("*").order("monthly_price"),
        supabase
          .from("tenant_subscriptions")
          .select(
            "provider, billing_interval, seats, status, current_period_end, cancel_at_period_end, locks_at, plans(name)",
          )
          .eq("tenant_id", panel.tenantId)
          .maybeSingle(),
        supabase.rpc("my_coupon", { p_tenant_id: panel.tenantId }),
      ]);
      if (cancelled) return;
      if (p.error || s.error || k.error) return setFailed(true);
      setCoupon(k.data as Coupon | null);
      setPlans(
        ((p.data ?? []) as PlanRecord[])
          .map(planFromRecord)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      const row = s.data as unknown as {
        provider: "polar" | "transfer";
        locks_at: string | null;
        billing_interval: "month" | "year";
        seats: number;
        status: string;
        current_period_end: string | null;
        cancel_at_period_end: boolean;
        plans: { name: string } | null;
      } | null;
      setSub(
        row && {
          provider: row.provider,
          locksAt: row.locks_at,
          planName: row.plans?.name ?? "Paket",
          interval: row.billing_interval,
          seats: row.seats,
          status: row.status,
          periodEnd: row.current_period_end,
          cancelAtPeriodEnd: row.cancel_at_period_end,
        },
      );
    })();
    return () => {
      cancelled = true;
    };
    // revision grows when the subscription or tenant status changes (realtime)
  }, [panel.isOwner, panel.tenantId, panel.revision]);

  if (!panel.isOwner)
    return (
      <Page title="Abonelik">
        <Alert tone="info" title="Bu sayfa Firma Sahibi içindir">
          Paket ve ödeme işlemlerini yalnızca Firma Sahibi yapabilir.
        </Alert>
      </Page>
    );

  const live = sub && !ENDED.includes(sub.status);
  // A card subscription starts the day it is paid, so days already paid by transfer are not sold twice.
  const canSwitch =
    live &&
    sub.provider === "transfer" &&
    (sub.status === "past_due" ||
      !sub.periodEnd ||
      new Date(sub.periodEnd).getTime() - Date.now() < 14 * 86_400_000);
  // Paid, and the webhook has not arrived: no second payment on a running transfer.
  const paid = params.get("odeme") === "tamam" && (!live || canSwitch);
  return (
    <Page
      title="Abonelik"
      description={
        live && sub.provider === "transfer" && !canSwitch
          ? "Ücret, çıkışı yapılmamış her çalışan için aylık veya yıllık alınır."
          : "Ücret, çıkışı yapılmamış her çalışan için aylık veya yıllık alınır. Kart ödemeleri Polar üzerinden güvenle işlenir; kart bilgileriniz Motivera'ya ulaşmaz."
      }
    >
      {paid && (
        <Alert tone="success" title="Ödemeniz alındı">
          Onay birkaç saniye içinde burada görünecek.
        </Alert>
      )}
      {failed && <Alert title="Abonelik bilgisi yüklenemedi">Sayfayı yenileyin.</Alert>}
      {sub &&
        (sub.provider === "transfer" ? (
          <TransferSubscription sub={sub} coupon={coupon} />
        ) : (
          <CurrentSubscription sub={sub} coupon={coupon} />
        ))}
      {canSwitch && !paid && (
        <Alert tone="info" title="Kartla da ödeyebilirsiniz">
          Kart aboneliği ödediğiniz gün başlar ve havale aboneliğinizin yerine geçer. Havaleyle
          ödediğiniz dönemden kalan günler karta aktarılmaz.
        </Alert>
      )}
      {sub !== undefined && (!live || canSwitch) && !(canSwitch && paid) && plans && (
        <PlanPicker
          plans={plans}
          seats={canSwitch ? sub.seats : undefined}
          // Same rule as public.checkout_coupon: months partly used on transfers do not move to the card.
          coupon={
            coupon && (coupon.state === "waiting" || coupon.duration === "forever") ? coupon : null
          }
          onPaid={() => setParams({ odeme: "tamam" })}
        />
      )}
    </Page>
  );
}

/** The firm's discount while it has a subscription. */
function CouponNote({ coupon: c }: { coupon: Coupon }) {
  // Noon: the same calendar day in every time zone near Türkiye.
  const day = (d: string) => dateFmt.format(new Date(`${d}T12:00:00`));
  const starts = c.since && new Date(`${c.since}T00:00:00`) > new Date() ? day(c.since) : null;
  return (
    <p className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm">
      <Tag aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium">{c.name}</span>: {couponText(c)}.{" "}
        {c.state === "waiting"
          ? "Sonraki ödemenizde düşülür."
          : starts
            ? `${starts} günkü ödemenizde başlar.`
            : c.until && `${day(c.until)} gününe kadar geçerli.`}
      </span>
    </p>
  );
}

/** Paid by bank transfer: the dates, and what to do; there is no Polar page to open. */
function TransferSubscription({ sub, coupon }: { sub: Subscription; coupon: Coupon | null }) {
  const s = SUBSCRIPTION_STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };
  const end = sub.periodEnd && dateFmt.format(new Date(sub.periodEnd));
  return (
    <Block
      title={sub.planName}
      icon={CreditCard}
      note={`Havale ile ödeme, ${sub.seats} çalışan`}
      action={
        <Badge tone={s.tone} dot>
          {s.label}
        </Badge>
      }
      bodyClassName={blockBodyClass}
    >
      {sub.status === "past_due" && sub.locksAt ? (
        <Alert title="Ödemeniz bekleniyor">
          Ödenmiş döneminiz {end} günü bitti. Ödeme işlenmezse hesap{" "}
          {dateFmt.format(new Date(sub.locksAt))} günü kilitlenir. Verileriniz silinmez.
        </Alert>
      ) : (
        end && (
          <p className="text-sm">
            {ENDED.includes(sub.status)
              ? `Ödenmiş döneminiz ${end} günü bitti.`
              : sub.cancelAtPeriodEnd
                ? `Abonelik ${end} günü sona erecek, sonrasında ekibiniz giriş yapamaz.`
                : `Ödenmiş döneminizin son günü ${end}. Bitmeden önce size e-postayla hatırlatırız.`}
          </p>
        )
      )}
      {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
      <p className="text-[0.8125rem] text-foreground-muted">
        Yeni dönemin ücretini havaleyle gönderdiğinizde Motivera ekibi işler, dönem kendiliğinden
        uzar. Sorularınız için Destek bölümünden yazabilirsiniz.
      </p>
    </Block>
  );
}

function CurrentSubscription({ sub, coupon }: { sub: Subscription; coupon: Coupon | null }) {
  const { slug } = usePanel();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const s = SUBSCRIPTION_STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };

  async function manage() {
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/portal`, {});
    if (status === 200 && data.url) return window.location.assign(data.url);
    setBusy(false);
    setAlert(
      status === 404
        ? "Firmanın kayıtlı aboneliği bulunamadı. Sayfayı yenileyin."
        : status === 502
          ? "Abonelik yönetimi açılamadı. Biraz sonra tekrar deneyin."
          : (ERRORS[status] ?? "Abonelik yönetimi açılamadı, tekrar deneyin."),
    );
  }

  return (
    <Block
      title={sub.planName}
      icon={CreditCard}
      note={
        <>
          {sub.interval === "month" ? "Aylık" : "Yıllık"} ödeme · {sub.seats} çalışan
        </>
      }
      action={
        <>
          <Badge tone={s.tone} dot>
            {s.label}
          </Badge>
        </>
      }
      bodyClassName={blockBodyClass}
    >
      {sub.periodEnd && !ENDED.includes(sub.status) && (
        <p className="text-sm">
          {sub.cancelAtPeriodEnd
            ? `Abonelik ${dateFmt.format(new Date(sub.periodEnd))} tarihinde sona erecek; sonrasında ekibiniz giriş yapamaz.`
            : `Sonraki ödeme: ${dateFmt.format(new Date(sub.periodEnd))}`}
        </p>
      )}
      {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
      {alert && <Alert>{alert}</Alert>}
      <div>
        <Button variant="secondary" disabled={busy} onClick={manage}>
          {busy ? "Açılıyor…" : "Aboneliği yönet"}
        </Button>
        <p className="mt-2 text-[0.8125rem] text-foreground-muted">
          Kart bilgisi, çalışan sayısı, faturalar ve iptal Polar sayfasında yönetilir.
        </p>
      </div>
    </Block>
  );
}

const POLAR_ORIGINS = ["https://polar.sh", "https://sandbox.polar.sh"];

/** Polar checkout session in embed mode, shown inside the page (not as an overlay). */
function embedUrl(url: string) {
  const u = new URL(url);
  u.searchParams.set("embed", "true");
  u.searchParams.set("embed_origin", window.location.origin);
  u.searchParams.set("theme", document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  return u.toString();
}

function LegalLink({ slug, children }: { slug: string; children: ReactNode }) {
  return (
    <a
      href={`https://motivera.app/${slug}`}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-primary underline underline-offset-4"
    >
      {children}
    </a>
  );
}

function PlanPicker({
  plans,
  seats: current = 1,
  coupon,
  onPaid,
}: {
  plans: Plan[];
  /** The headcount paid for until now. */
  seats?: number;
  /** The discount a new card subscription starts with. */
  coupon: Coupon | null;
  onPaid: () => void;
}) {
  const { slug, email } = usePanel();
  const [interval, setInterval] = useState<"month" | "year">("month");
  const first = plans.find((p) => p.isFeatured) ?? plans[0];
  const [planId, setPlanId] = useState(first?.id ?? "");
  const plan = plans.find((p) => p.id === planId);
  const [seats, setSeats] = useState(String(Math.max(first?.minSeats ?? 1, current)));
  const [billingEmail, setBillingEmail] = useState(email);
  const [errors, setErrors] = useState<{
    seats?: string;
    billingEmail?: string;
    accepted?: string;
  }>({});
  const [accepted, setAccepted] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Messages from the embedded checkout (same protocol as @polar-sh/checkout's overlay).
  useEffect(() => {
    if (!checkoutUrl) return;
    const onMessage = ({ origin, data }: MessageEvent) => {
      if (!POLAR_ORIGINS.includes(origin) || data?.type !== "POLAR_CHECKOUT") return;
      if (data.event === "loaded") setLoaded(true);
      if (data.event === "close") setCheckoutUrl(null);
      if (data.event === "success") onPaid();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [checkoutUrl, onPaid]);

  if (!plans.length)
    return (
      <Alert tone="info" title="Henüz paket yok">
        Paketler tanımlanınca burada görünecek.
      </Alert>
    );

  const count = Number(seats);
  const unit = plan ? (interval === "month" ? plan.monthlyPrice : plan.yearlyPrice) : 0;
  const per = interval === "month" ? "ay" : "yıl";
  const locked = Boolean(checkoutUrl);
  const off = coupon && couponFits(coupon, interval) ? coupon : null;
  const total = off ? withCoupon(unit * count, off.percent) : unit * count;

  async function pay() {
    if (!plan) return;
    const next: typeof errors = {};
    if (!Number.isInteger(count) || count < plan.minSeats)
      next.seats = `Bu pakette en az ${plan.minSeats} çalışan seçilmeli`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail.trim()))
      next.billingEmail = "Geçerli bir e-posta adresi girin";
    if (!accepted) next.accepted = "Devam etmek için sözleşmeyi ve iade koşullarını onaylayın";
    setErrors(next);
    if (next.seats || next.billingEmail || next.accepted) return;
    setAlert(null);
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/checkout`, {
      planId: plan.id,
      interval,
      seats: count,
      billingEmail: billingEmail.trim(),
      acceptTerms: true,
    });
    setBusy(false);
    if (status === 201 && data.url) {
      setLoaded(false);
      return setCheckoutUrl(data.url);
    }
    if (status === 400 && data.minSeats)
      return setErrors({ seats: `Bu pakette en az ${data.minSeats} çalışan seçilmeli` });
    if (data.error === "polar_coupon")
      return setAlert(
        "İndiriminiz ödeme sayfasına aktarılamadı, bu yüzden sayfa açılmadı. Biraz sonra tekrar deneyin, sürerse Destek bölümünden yazın.",
      );
    setAlert(ERRORS[status] ?? "Ödeme sayfası açılamadı, tekrar deneyin.");
  }

  return (
    <section className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="flex flex-col gap-5 lg:sticky lg:top-6">
        <div
          role="radiogroup"
          aria-label="Ödeme dönemi"
          className="inline-flex w-fit rounded-full bg-surface-muted p-1"
        >
          {(["month", "year"] as const).map((i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={interval === i}
              disabled={locked}
              onClick={() => setInterval(i)}
              className={cn(
                "h-9 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                interval === i
                  ? "bg-background text-foreground shadow-(--shadow-control)"
                  : "text-foreground-muted",
              )}
            >
              {i === "month" ? "Aylık" : "Yıllık"}
            </button>
          ))}
        </div>

        <div role="radiogroup" aria-label="Paket" className="flex flex-col gap-2">
          {plans.map((p) => {
            const selected = p.id === planId;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={locked}
                onClick={() => {
                  setPlanId(p.id);
                  if (Number(seats) < p.minSeats) setSeats(String(p.minSeats));
                }}
                className={cn(
                  "flex items-start justify-between gap-4 rounded-card border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                  selected
                    ? "border-primary bg-accent-soft/40"
                    : "border-border/70 hover:border-border-strong/60",
                  locked && !selected && "opacity-50",
                )}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-heading font-semibold">{p.name}</span>
                    {p.badge && <Badge tone="accent">{p.badge}</Badge>}
                  </span>
                  {(p.tagline || p.description) && (
                    <span className="text-[0.8125rem] text-foreground-muted">
                      {p.tagline || p.description}
                    </span>
                  )}
                  {p.minSeats > 1 && (
                    <span className="text-[0.75rem] text-foreground-muted">
                      En az {p.minSeats} çalışan
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right text-sm tabular-nums">
                  <span className="block font-semibold">
                    {formatKurus(interval === "month" ? p.monthlyPrice : p.yearlyPrice)}
                  </span>
                  <span className="text-[0.75rem] text-foreground-muted">çalışan / {per}</span>
                </span>
              </button>
            );
          })}
        </div>

        {plan && !locked && (
          <details className="rounded-card ring-1 ring-border">
            <summary className="cursor-pointer rounded-card px-4 py-3 text-sm font-medium">
              {plan.name} paketinde neler var
            </summary>
            <PlanContents plan={plan} className="px-4 pt-1 pb-4" />
          </details>
        )}

        <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <Field label="Çalışan sayısı" error={errors.seats}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={plan?.minSeats ?? 1}
                inputMode="numeric"
                disabled={locked}
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Fatura e-postası"
            error={errors.billingEmail}
            hint="Faturalar buraya gider. Birden fazla firmanız varsa her biri için ayrı adres kullanın."
          >
            {(p) => (
              <Input
                {...p}
                type="email"
                autoComplete="email"
                disabled={locked}
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
              />
            )}
          </Field>
        </div>

        {coupon && (
          <p
            role="status"
            className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm"
          >
            <Tag aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{coupon.name}</span>: {couponText(coupon)}.{" "}
              {off
                ? "Ödeme formunda kendiliğinden düşülür."
                : "Yalnızca aylık ödemede geçerli, yıllık seçerseniz düşülmez."}
            </span>
          </p>
        )}
        {plan && Number.isInteger(count) && count > 0 && (
          <div className="flex items-baseline justify-between gap-3 border-t border-border/70 pt-4">
            <span className="text-sm text-foreground-muted">
              {count} çalışan × {formatKurus(unit)}
            </span>
            <span className="text-right">
              {off && (
                <span className="block text-sm text-foreground-muted tabular-nums">
                  <span className="sr-only">İndirimsiz fiyat </span>
                  <s>{formatKurus(unit * count)}</s>
                </span>
              )}
              <span className="font-heading text-xl font-semibold tabular-nums">
                {formatKurus(total)}
              </span>
              <span className="text-sm text-foreground-muted"> / {per}</span>
              {off && off.duration !== "forever" && (
                <span className="block text-[0.8125rem]">
                  {off.duration === "once" ? "İlk ödemeden" : `${off.months} aydan`} sonra{" "}
                  {formatKurus(unit * count)} / {per}
                </span>
              )}
              <span className="block text-[0.75rem] text-foreground-muted">
                Türkiye’de vergiler dahil, dökümü ödeme formunda
              </span>
            </span>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <div className="flex items-start gap-3">
            <Checkbox
              id="accept-terms"
              checked={accepted}
              disabled={locked}
              onCheckedChange={(v) => setAccepted(v === true)}
              aria-invalid={Boolean(errors.accepted)}
              aria-describedby={errors.accepted ? "accept-terms-error" : undefined}
              className="mt-0.5"
            />
            <label htmlFor="accept-terms" className="text-sm leading-normal">
              <LegalLink slug="mesafeli-satis-sozlesmesi">
                Ön bilgilendirmeyi ve Mesafeli Satış Sözleşmesi
              </LegalLink>
              ’ni, <LegalLink slug="teslimat-iade">Teslimat ve İade Koşulları</LegalLink>’nı okudum
              ve kabul ediyorum.
            </label>
          </div>
          {errors.accepted && (
            <p
              id="accept-terms-error"
              className="pl-[1.875rem] text-[0.8125rem] font-medium text-danger"
            >
              {errors.accepted}
            </p>
          )}
        </div>
        <p className="text-[0.8125rem] text-foreground-muted">
          Ödeme formunda siparişi onaylamanız ödeme yükümlülüğü doğurur. Abonelik, iptal edilene
          kadar her {per} sonunda yenilenir.
        </p>
        {alert && <Alert>{alert}</Alert>}
        {locked ? (
          <Button variant="secondary" onClick={() => setCheckoutUrl(null)}>
            Seçimi değiştir
          </Button>
        ) : (
          <Button disabled={busy || !plan} onClick={pay}>
            {busy ? "Ödeme formu hazırlanıyor…" : "Ödemeye geç"}
          </Button>
        )}
      </div>

      <div className="relative min-h-[36rem] overflow-hidden rounded-card border border-border/70 bg-surface lg:h-[calc(100dvh-10rem)]">
        {checkoutUrl ? (
          <>
            {!loaded && (
              <p className="absolute inset-0 grid place-items-center text-sm text-foreground-muted">
                Ödeme formu yükleniyor…
              </p>
            )}
            <iframe
              title="Polar ödeme formu"
              src={embedUrl(checkoutUrl)}
              allow="payment 'self' https://polar.sh https://sandbox.polar.sh; publickey-credentials-get 'self' https://polar.sh https://sandbox.polar.sh"
              className="relative size-full border-0"
            />
          </>
        ) : (
          <div className="flex h-full min-h-[36rem] flex-col justify-center gap-2 px-8 text-sm text-foreground-muted">
            <p className="font-heading text-base font-semibold text-foreground">Ödeme formu</p>
            <p>
              Paketinizi ve çalışan sayısını seçip “Ödemeye geç”e basın; kart formu burada açılır.
            </p>
            <p>Kart bilgileriniz Polar ve Stripe tarafından işlenir, Motivera'ya ulaşmaz.</p>
          </div>
        )}
      </div>
      {checkoutUrl && (
        <p className="text-[0.8125rem] text-foreground-muted lg:col-start-2">
          Form açılmadıysa{" "}
          <a
            href={checkoutUrl}
            className="font-medium text-foreground underline underline-offset-4"
          >
            ödemeye Polar sayfasında devam edin
          </a>
          .
        </p>
      )}
    </section>
  );
}
