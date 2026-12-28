import { Accordion } from "@animate-ui/react/primitives/radix-ui/accordion";
import { rich, t } from "@motivera/ui/i18n";
import {
  CORE_FEATURES,
  FEATURES,
  PACKAGE_MODULES,
  TRANSFER_MONTHS,
  couponFits,
  couponText,
  discountOf,
  transferAmount,
  withCoupon,
} from "@motivera/shared";
import {
  Alert,
  AvatarStack,
  Badge,
  Block,
  Button,
  Checkbox,
  IconTile,
  Illustration,
  Input,
  PlanContents,
  type StackPerson,
  type AnimatedIcon,
  TableFrame,
  blockBodyClass,
  cn,
  formatKurus,
} from "@motivera/ui";
import {
  ArrowLeft,
  CalendarCheck,
  Check,
  ChevronDown,
  CreditCard,
  FileText,
  Headphones,
  Layers,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  Tag,
  TriangleAlert,
  Users,
} from "@motivera/ui/icons";
import { Briefcase, Building2, Rocket } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { InvoiceStep } from "./billing-invoice";
import { type Coupon, ERRORS, type Plan, type Transfer, post } from "./billing-parts";
import { BankIcon, type Order, TransferPay } from "./billing-transfer";
import { Choice, Step } from "./billing-ui";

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

type Interval = "month" | "year";
const PLAN_ICONS = [Rocket, Briefcase, Building2] as unknown as AnimatedIcon[];
const priceOf = (p: Plan, i: Interval) => (i === "month" ? p.monthlyPrice : p.yearlyPrice);
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** The order in four steps, paid by card (Polar's form) or by bank transfer. */
export function PlanPicker({
  plans,
  staff,
  seats: current = 1,
  coupon,
  discount,
  transfer,
  cardAllowed,
  onReload,
  onReport,
  onPaid,
}: {
  plans: Plan[];
  /** People on the payroll: the subscription covers at least these. */
  staff: number;
  /** The headcount paid for until now. */
  seats?: number;
  /** The discount a new card subscription starts with. */
  coupon: Coupon | null;
  /** The firm's discount of any kind: a transfer takes it off on the server. */
  discount: Coupon | null;
  transfer: Transfer;
  /** False while paid transfer days are left: a card subscription starts the day it is paid. */
  cardAllowed: boolean;
  onReload: () => Promise<void>;
  /** The owner has sent the money and reports it. */
  onReport: (order: Order) => void;
  onPaid: () => void;
}) {
  const { slug, email, tenantId } = usePanel();
  const open = transfer.order;
  const bank = transfer.banks.length > 0 && !transfer.card_running && !transfer.blocked;
  const [picked, setMethod] = useState<"card" | "transfer">(open ? "transfer" : "card");
  const method = bank && (picked === "transfer" || !cardAllowed) ? "transfer" : "card";
  const [months, setMonths] = useState(open?.months ?? 1);
  // A card sells a month or a year; a transfer also three and six months.
  const paidMonths = method === "card" && months !== 12 ? 1 : months;
  const interval: Interval = paidMonths === 12 ? "year" : "month";
  const first =
    plans.find((p) => p.id === open?.plan_id) ?? plans.find((p) => p.isFeatured) ?? plans[0];
  const [planId, setPlanId] = useState(first?.id ?? "");
  const plan = plans.find((p) => p.id === planId);
  const [seats, setSeats] = useState(
    String(Math.max(first?.minSeats ?? 1, current, staff, open?.seats ?? 0)),
  );
  const [errors, setErrors] = useState<{ seats?: string; accepted?: string }>({});
  const [accepted, setAccepted] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  // Open for as long as the server finds something wrong, also when that turns up later.
  const invoiceOpen = editing || transfer.problems.length > 0;
  // Bank details and the code belong to one choice: any change asks for them again.
  const [made, setMade] = useState<{ key: string; order: Order } | null>(null);
  const [people, setPeople] = useState<StackPerson[]>([]);
  const form = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", tenantId)
      .neq("status", "left")
      .order("first_name")
      .then(({ data }) => {
        if (cancelled) return;
        setPeople((data ?? []).map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}` })));
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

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
  useEffect(() => {
    if (checkoutUrl) form.current?.focus();
  }, [checkoutUrl]);

  if (!plan)
    return (
      <Alert tone="info" title={t("Henüz paket yok")}>
        {t("Paketler tanımlanınca burada görünecek.")}
      </Alert>
    );

  const count = Number(seats);
  const valid = Number.isInteger(count) && count > 0;
  const minSeats = Math.max(plan.minSeats, staff);
  const unit = priceOf(plan, interval);
  const per = interval === "month" ? t("ay") : t("yıl");
  const off = method === "card" && coupon && couponFits(coupon, interval) ? coupon : null;
  const full = method === "card" ? unit * count : transferAmount(plan, count, paidMonths);
  const key = `${planId}-${paidMonths}-${count}`;
  const order = made?.key === key ? made.order : null;
  const total =
    method === "card" ? (off ? withCoupon(full, off.percent) : full) : (order?.amount ?? full);
  const saved = (plan.monthlyPrice * 12 - plan.yearlyPrice) * count;
  const bestOff = Math.max(...plans.map((p) => discountOf(p.monthlyPrice, p.yearlyPrice)));
  const seatError =
    valid && count >= minSeats
      ? null
      : staff >= plan.minSeats
        ? t("{count} personeliniz var, daha azı seçilemez", { count: staff })
        : t("Bu pakette en az {minSeats} çalışan seçilmeli", { minSeats });
  const invoiceError = invoiceOpen
    ? t("Önce 2. adımdaki fatura bilgilerini tamamlayıp kaydedin.")
    : null;
  const terms = rich("{terms}’ni, {delivery}’nı okudum ve kabul ediyorum.", {
    terms: (
      <LegalLink slug="mesafeli-satis-sozlesmesi">
        {t("Ön bilgilendirmeyi ve Mesafeli Satış Sözleşmesi")}
      </LegalLink>
    ),
    delivery: <LegalLink slug="teslimat-iade">{t("Teslimat ve İade Koşulları")}</LegalLink>,
  });

  async function pay() {
    if (!plan || seatError || invoiceError) return;
    if (!accepted)
      return setErrors({
        accepted: t("Devam etmek için sözleşmeyi ve iade koşullarını onaylayın"),
      });
    setErrors({});
    setAlert(null);
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/checkout`, {
      planId: plan.id,
      interval,
      seats: count,
      billingEmail: transfer.invoice?.billing_email ?? email,
      acceptTerms: true,
    });
    setBusy(false);
    if (status === 201 && data.url) {
      setLoaded(false);
      return setCheckoutUrl(data.url);
    }
    if (status === 400 && data.minSeats)
      return setErrors({
        seats: t("En az {minSeats} çalışan seçilmeli", { minSeats: data.minSeats }),
      });
    if (data.error === "invoice") {
      await onReload();
      return setAlert(t("Fatura bilgilerinde eksik ya da hatalı alan var."));
    }
    if (data.error === "transfer_waiting") return void (await onReload());
    if (data.error === "polar_coupon")
      return setAlert(
        t(
          "İndiriminiz ödeme sayfasına aktarılamadı, bu yüzden sayfa açılmadı. Biraz sonra tekrar deneyin, sürerse Destek bölümünden yazın.",
        ),
      );
    setAlert(ERRORS[status] ?? t("Ödeme sayfası açılamadı, tekrar deneyin."));
  }

  const sums = valid && (
    <dl className="flex flex-col gap-2 text-sm">
      {method === "card" && (
        <Sum
          label={t("{count} çalışan × {x}", { count, x: formatKurus(unit) })}
          value={formatKurus(full)}
        />
      )}
      {off && (
        <Sum
          label={`${off.name} (${couponText(off)})`}
          value={`−${formatKurus(full - total)}`}
          good
        />
      )}
      {method === "transfer" && order && order.discount > 0 && (
        <Sum
          label={discount?.name ?? t("İndirim")}
          value={`−${formatKurus(order.discount)}`}
          good
        />
      )}
      <div
        className={cn(
          "flex items-end justify-between gap-3",
          // A line only when there is something above it to add up.
          (method === "card" || Boolean(order?.discount)) &&
            "mt-1 border-t-2 border-dashed border-border pt-3",
        )}
      >
        <dt className="pb-1 font-medium">{t("Ödenecek", undefined, "due")}</dt>
        <dd className="text-right">
          <span className="font-heading text-[1.75rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">
            {formatKurus(total)}
          </span>
          {method === "card" && <span className="text-foreground-muted"> / {per}</span>}
        </dd>
      </div>
      <div className="flex flex-col text-right text-[0.8125rem] text-foreground-muted">
        <dt className="sr-only">{t("Not")}</dt>
        {off && off.duration !== "forever" && (
          <dd>
            {off.duration === "once"
              ? t("İlk ödemeden")
              : t("{count} aydan", { count: off.months ?? "" })}{" "}
            {t("sonra {price} / {per}", { price: formatKurus(full), per })}
          </dd>
        )}
        {method === "transfer" && discount && !order && (
          <dd>
            {t("İndiriminiz havale tutarında düşülür; kesin tutar banka bilgileriyle görünür.")}
          </dd>
        )}
        <dd>{t("Türkiye’de vergiler dahil")}</dd>
      </div>
    </dl>
  );

  if (checkoutUrl)
    return (
      <section
        ref={form}
        tabIndex={-1}
        aria-label={t("Ödeme")}
        className="grid items-start gap-5 outline-none lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]"
      >
        <Block
          title={t("{name} paketi", { name: plan.name })}
          note={interval === "month" ? t("Aylık ödeme") : t("Yıllık ödeme")}
          icon={Layers}
          className="lg:sticky lg:top-6"
          bodyClassName={blockBodyClass}
        >
          {sums}
          <Button variant="secondary" onClick={() => setCheckoutUrl(null)}>
            <ArrowLeft />
            {t("Seçimi değiştir")}
          </Button>
          <Promises />
        </Block>
        <div className="flex flex-col gap-3">
          <div className="relative h-[calc(100dvh-9rem)] min-h-[40rem] overflow-hidden rounded-shell border border-border bg-surface shadow-shell">
            {!loaded && (
              <p
                role="status"
                className="absolute inset-0 grid place-items-center text-sm text-foreground-muted"
              >
                {t("Ödeme formu yükleniyor…")}
              </p>
            )}
            <iframe
              title={t("Polar ödeme formu")}
              src={embedUrl(checkoutUrl)}
              allow="payment 'self' https://polar.sh https://sandbox.polar.sh; publickey-credentials-get 'self' https://polar.sh https://sandbox.polar.sh"
              className="relative size-full border-0"
            />
          </div>
          <p className="text-[0.8125rem] text-foreground-muted">
            {t("Form açılmadıysa")}{" "}
            <a
              href={checkoutUrl}
              className="font-medium text-foreground underline underline-offset-4"
            >
              {t("ödemeye Polar sayfasında devam edin")}
            </a>
            .
          </p>
        </div>
      </section>
    );

  return (
    <>
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <Step
            no={1}
            icon={Layers}
            title={t("Paket ve kişi sayısı")}
            note={t("Ekibinize uyanı seçin.")}
          >
            <div role="radiogroup" aria-label={t("Ödeme dönemi")} className="flex flex-wrap gap-2">
              {(method === "card" ? [1, 12] : TRANSFER_MONTHS).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  role="radio"
                  aria-checked={paidMonths === m}
                  variant={paidMonths === m ? "primary" : "secondary"}
                  onClick={() => setMonths(m)}
                >
                  {m === 12
                    ? t("Yıllık")
                    : m === 1 && method === "card"
                      ? t("Aylık")
                      : t("{count} ay", { count: m })}
                  {m === 12 && bestOff > 0 && (
                    <Badge tone="success">
                      {plans.length > 1
                        ? t("%{x} varan indirim", { x: bestOff.toLocaleString("tr-TR") })
                        : t("%{x} indirim", { x: bestOff.toLocaleString("tr-TR") })}
                    </Badge>
                  )}
                </Button>
              ))}
            </div>
            <div
              role="radiogroup"
              aria-label={t("Paket")}
              className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]"
            >
              {plans.map((p, i) => (
                <PlanOption
                  key={p.id}
                  plan={p}
                  icon={PLAN_ICONS[i % PLAN_ICONS.length]!}
                  interval={interval}
                  count={valid ? Math.max(count, p.minSeats) : Math.max(staff, p.minSeats)}
                  selected={p.id === planId}
                  onSelect={() => {
                    setPlanId(p.id);
                    if (Number(seats) < p.minSeats) setSeats(String(p.minSeats));
                  }}
                />
              ))}
            </div>
            <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
              <span className="font-medium text-foreground">{t("Her pakette:")} </span>
              {CORE_FEATURES.map((f) => t(f)).join(", ")}
            </p>
            <div className="flex flex-wrap items-center gap-5 rounded-card border-2 border-border p-4">
              <IconTile icon={Users} tone="accent" size="md" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-heading font-semibold">{t("Kaç kişilik?")}</p>
                <p className="text-sm text-foreground-muted">
                  {t("Ekibinizde {count} kişi var, altına inilemez. İşten ayrılanlar sayılmaz.", {
                    count: staff,
                  })}
                </p>
                {(errors.seats ?? seatError) && (
                  <p role="alert" className="flex items-center gap-2 text-sm text-danger">
                    <TriangleAlert aria-hidden className="size-4 shrink-0" />
                    {errors.seats ?? seatError}
                  </p>
                )}
                <AvatarStack people={people} max={5} className="mt-2" />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={t("Bir kişi azalt")}
                  disabled={!valid || count <= minSeats}
                  onClick={() => setSeats(String(count - 1))}
                >
                  <Minus />
                </Button>
                <Input
                  aria-label={t("Çalışan sayısı")}
                  type="number"
                  min={minSeats}
                  inputMode="numeric"
                  value={seats}
                  aria-invalid={Boolean(seatError)}
                  onChange={(e) => {
                    setSeats(e.target.value);
                    setErrors({});
                  }}
                  className="w-24 text-center font-semibold tabular-nums"
                />
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={t("Bir kişi artır")}
                  onClick={() => setSeats(String(valid ? Math.max(count + 1, minSeats) : minSeats))}
                >
                  <Plus />
                </Button>
              </div>
            </div>
          </Step>

          <Step
            no={2}
            icon={FileText}
            title={t("Fatura bilgileri")}
            note={t("Faturanız belirttiğiniz e-posta adresine iletilir.")}
          >
            <InvoiceStep
              tenantId={tenantId}
              email={email}
              info={transfer.invoice}
              problems={transfer.problems}
              editing={invoiceOpen}
              onEditing={setEditing}
              onSaved={onReload}
            />
          </Step>

          <Step
            no={3}
            icon={CreditCard}
            title={t("Ödeme yöntemi")}
            note={bank ? t("İkisi de aynı paketi açar.") : t("Kartla güvenli ödeme.")}
          >
            <div
              role="radiogroup"
              aria-label={t("Ödeme yöntemi")}
              className="grid gap-3 md:grid-cols-2"
            >
              <Choice
                checked={method === "card"}
                disabled={!cardAllowed}
                onSelect={() => setMethod("card")}
                icon={CreditCard}
                title={t("Kredi / banka kartı")}
              >
                <span className="text-sm text-foreground-muted">
                  {cardAllowed
                    ? t("Anında açılır, kendiliğinden yenilenir.")
                    : t("Ödenmiş döneminizin bitmesine 14 günden az kalınca seçilebilir.")}
                </span>
              </Choice>
              {bank && (
                <Choice
                  checked={method === "transfer"}
                  onSelect={() => setMethod("transfer")}
                  icon={BankIcon}
                  title={t("Havale / EFT / FAST")}
                >
                  <span className="text-sm text-foreground-muted">
                    {t("Dekontla bildirirsiniz, onaylanınca açılır.")}
                  </span>
                </Choice>
              )}
            </div>
          </Step>

          {method === "transfer" ? (
            <Step
              no={4}
              icon={BankIcon}
              title={t("Havaleyi gönderin ve bildirin")}
              note={t("Açıklamaya yalnızca referans kodunu yazmanız yeterli.")}
              last
            >
              <TransferPay
                transfer={transfer}
                planId={planId}
                months={paidMonths}
                seats={count}
                blocked={seatError ?? invoiceError}
                terms={terms}
                order={order}
                onOrder={(o) => setMade({ key, order: o })}
                onReport={() => order && onReport(order)}
              />
            </Step>
          ) : (
            <Step
              no={4}
              icon={Send}
              title={t("Kartla ödeyin")}
              note={t("Ödeme formu bu sayfada açılır.")}
              last
            >
              <div className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-border p-8 text-center">
                <Illustration name="form" className="w-44" />
                <div className="flex items-start gap-3 text-left">
                  <Checkbox
                    id="accept-terms"
                    checked={accepted}
                    onCheckedChange={(v) => setAccepted(v === true)}
                    aria-invalid={Boolean(errors.accepted)}
                    aria-describedby={errors.accepted ? "accept-terms-error" : undefined}
                    className="mt-0.5"
                  />
                  <label htmlFor="accept-terms" className="text-sm leading-normal">
                    {terms}
                  </label>
                </div>
                {errors.accepted && (
                  <p id="accept-terms-error" className="text-sm font-medium text-danger">
                    {errors.accepted}
                  </p>
                )}
                {(seatError ?? invoiceError) && (
                  <p className="text-sm text-danger">{seatError ?? invoiceError}</p>
                )}
                {alert && <Alert>{alert}</Alert>}
                <Button
                  size="lg"
                  disabled={!cardAllowed || busy || Boolean(seatError ?? invoiceError)}
                  onClick={() => void pay()}
                >
                  <CreditCard />
                  {busy ? t("Ödeme formu hazırlanıyor…") : t("Ödemeye geç")}
                </Button>
                <p className="max-w-md text-xs leading-relaxed text-foreground-muted">
                  {t(
                    "Ödeme formunda siparişi onaylamanız ödeme yükümlülüğü doğurur. Abonelik, iptal edilene kadar her {per} sonunda yenilenir.",
                    { per },
                  )}
                </p>
              </div>
              <Promises />
            </Step>
          )}
        </div>

        <aside className="overflow-hidden rounded-shell bg-surface-muted xl:sticky xl:top-6">
          <div className="flex items-center gap-3 border-b-2 border-background px-5 py-4">
            <IconTile icon={MODULE_ICONS.talepler} tone="accent" size="md" />
            <h2 className="font-heading font-semibold">{t("Siparişiniz")}</h2>
          </div>
          <ul className="flex flex-col gap-3 px-5 py-4 text-sm">
            {(
              [
                [Layers, t("{name} paketi", { name: plan.name })],
                [Users, t("{count} kişi", { count: valid ? count : minSeats })],
                [
                  CalendarCheck,
                  paidMonths === 12 ? t("1 yıl") : t("{count} ay", { count: paidMonths }),
                ],
                [
                  method === "card" ? CreditCard : BankIcon,
                  method === "card" ? t("Kartla") : t("Havaleyle"),
                ],
              ] as [AnimatedIcon, string][]
            ).map(([Icon, text], i) => (
              <li key={i} className="flex items-center gap-3">
                <Icon aria-hidden className="size-4 text-primary" />
                {text}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3 border-t-2 border-dashed border-border px-5 py-4">
            {coupon && method === "card" && !off && (
              <p className="flex items-start gap-2.5 text-sm">
                <Tag aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {rich("{name} ({value}) yalnızca aylık ödemede geçerli.", {
                    name: <span className="font-medium">{coupon.name}</span>,
                    value: couponText(coupon),
                  })}
                </span>
              </p>
            )}
            {sums}
            {valid && saved > 0 && !coupon && !discount && (
              <p
                role="status"
                className="rounded-control bg-success/10 px-3.5 py-2.5 text-[0.8125rem] font-medium text-success"
              >
                {interval === "year"
                  ? t("Aylık ödemeye göre yılda {x} daha az ödersiniz.", { x: formatKurus(saved) })
                  : t("Yıllık ödeseniz yılda {x} daha az ödersiniz.", { x: formatKurus(saved) })}
              </p>
            )}
          </div>
        </aside>
      </div>

      {plans.length > 1 ? (
        <Compare plans={plans} chosen={planId} />
      ) : (
        <Block
          title={t("{name} paketinde neler var", { name: plan.name })}
          icon={Layers}
          bodyClassName={blockBodyClass}
        >
          <PlanContents plan={plan} />
        </Block>
      )}
      <Questions slug={slug} />
    </>
  );
}

function Sum({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", good && "text-success")}>
      <dt className={cn("min-w-0 [overflow-wrap:anywhere]", !good && "text-foreground-muted")}>
        {label}
      </dt>
      <dd className="shrink-0 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Promises() {
  return (
    <ul className="flex flex-col gap-2.5 border-t border-border/70 pt-4 text-[0.8125rem] leading-snug text-foreground-muted">
      <li className="flex gap-2.5">
        <ShieldCheck aria-hidden className="size-4 shrink-0 text-foreground" />
        {t("Kart bilgileriniz Polar ve Stripe tarafından işlenir, Motivera'ya ulaşmaz.")}
      </li>
      <li className="flex gap-2.5">
        <CalendarCheck aria-hidden className="size-4 shrink-0 text-foreground" />
        {t("Dilediğiniz zaman iptal edin, ödediğiniz dönemin sonuna kadar kullanın.")}
      </li>
      <li className="flex gap-2.5">
        <FileText aria-hidden className="size-4 shrink-0 text-foreground" />
        {t("Faturanız fatura e-postanıza gelir.")}
      </li>
    </ul>
  );
}

function PlanOption({
  plan,
  icon,
  interval,
  count,
  selected,
  onSelect,
}: {
  plan: Plan;
  icon: AnimatedIcon;
  interval: Interval;
  count: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const open = new Set(plan.features);
  // The firm's own words first, then the modules; the table below has the rest.
  const lines = [
    ...plan.highlights,
    ...PACKAGE_MODULES.filter((m) => m.features.some((f) => open.has(f))).map((m) => t(m.label)),
  ].slice(0, 8);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-card border-2 p-4 text-left transition-[border-color,background-color]",
        focusRing,
        selected ? "border-primary bg-primary/5" : "border-border hover:border-border-strong/60",
      )}
    >
      <span className="flex w-full items-start gap-3">
        <IconTile icon={icon} tone={selected ? "accent" : "neutral"} size="md" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-heading text-lg leading-tight font-semibold [overflow-wrap:anywhere]">
              {plan.name}
            </span>
            {plan.badge && <Badge tone="accent">{plan.badge}</Badge>}
          </span>
          {(plan.tagline || plan.description) && (
            <span className="text-[0.8125rem] leading-snug text-foreground-muted">
              {plan.tagline || plan.description}
            </span>
          )}
        </span>
        <span
          aria-hidden
          className={cn(
            "grid size-5 shrink-0 place-items-center rounded-full border",
            selected ? "border-primary bg-primary text-on-primary" : "border-border-strong/60",
          )}
        >
          {selected && <Check className="size-3" strokeWidth={3} />}
        </span>
      </span>
      <span className="flex flex-col gap-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-heading text-[2rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">
            {formatKurus(interval === "month" ? plan.monthlyPrice : plan.yearlyPrice / 12)}
          </span>
          <span className="text-sm text-foreground-muted">{t("çalışan / ay")}</span>
        </span>
        <span className="text-[0.8125rem] text-foreground-muted">
          {interval === "month"
            ? t("{count} kişi için ayda", { count })
            : t("{count} kişi için yılda", { count })}{" "}
          <span className="font-medium text-foreground tabular-nums">
            {formatKurus(priceOf(plan, interval) * count)}
          </span>
        </span>
      </span>
      <span className="flex flex-col gap-2 border-t-2 border-border pt-3">
        {lines.map((l) => (
          <span key={l} className="flex gap-2.5 text-sm">
            <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={2.5} />
            {l}
          </span>
        ))}
      </span>
    </button>
  );
}

const rowHead = "h-12 border-border/60 px-4 font-normal [tr:not(:last-child)>&]:border-b";
const amount = (n: number | null, unit: string) =>
  n === null ? t("Sınırsız") : `${n.toLocaleString("tr-TR")} ${unit}`.trim();

function Compare({ plans, chosen }: { plans: Plan[]; chosen: string }) {
  const [open, setOpen] = useState(false);
  const cell = (id: string) => cn(id === chosen && "font-medium text-foreground");
  return (
    <Block
      title={t("Paketleri karşılaştırın")}
      note={t("Her özelliğin hangi pakette olduğu tek tabloda.")}
      icon={Layers}
      action={
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t("Tabloyu kapat") : t("Tabloyu aç")}
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
        </Button>
      }
      bodyClassName={open ? "border-0 p-0" : "hidden"}
    >
      <TableFrame
        label={t("Paket karşılaştırması")}
        caption={t("Paketlerin özellikleri ve sınırları")}
      >
        <thead>
          <tr>
            <th scope="col">{t("Özellik")}</th>
            {plans.map((p) => (
              <th key={p.id} scope="col">
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PACKAGE_MODULES.flatMap((m) => m.features).map((f) => (
            <tr key={f}>
              <th scope="row" className={rowHead}>
                {t(FEATURES[f].label)}
              </th>
              {plans.map((p) => (
                <td key={p.id}>
                  {p.features.includes(f) ? (
                    <>
                      <Check aria-hidden className="size-4 text-primary" strokeWidth={2.5} />
                      <span className="sr-only">{t("Var", undefined, "included")}</span>
                    </>
                  ) : (
                    <span className="text-foreground-muted">
                      {t("Yok", undefined, "not included")}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
          {(
            [
              [t("Depolama"), (p: Plan) => amount(p.storageGb, "GB")],
              [t("Aylık SMS"), (p: Plan) => amount(p.smsPerMonth, "")],
              [t("Akış"), (p: Plan) => amount(p.flowLimit, "")],
              [t("En az çalışan"), (p: Plan) => String(p.minSeats)],
            ] as const
          ).map(([label, value]) => (
            <tr key={label}>
              <th scope="row" className={rowHead}>
                {label}
              </th>
              {plans.map((p) => (
                <td key={p.id} className={cell(p.id)}>
                  {value(p)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </TableFrame>
    </Block>
  );
}

// Same facts as the distance sales contract and the refund terms (apps/site/content/legal).
const QUESTIONS = [
  {
    q: t("Abonelik ne zaman başlar?"),
    a: t(
      "Kartla ödemede ödediğiniz gün, ödeme onaylandıktan sonra birkaç dakika içinde. Havaleyle ödemede Motivera ödemeyi onayladığında. Kurduğunuz hiçbir şey değişmez.",
    ),
  },
  {
    q: t("Yeni personel alırsam ne olur?"),
    a: t(
      "Kartla ödenen abonelik kendiliğinden büyür. Aylık ödemede kalan günlerin farkı sonraki faturanıza eklenir, yıllık ödemede kartınızdan alınır. Havaleyle ödenen abonelikte sayı dönem içinde değişmez.",
    ),
  },
  {
    q: t("Personel sayım azalırsa?"),
    a: t(
      "Kartla ödenen abonelikte kişi sayısını bu sayfadan azaltırsınız, yeni sayı sonraki yenilemede geçerli olur. Havaleyle ödemede yeni dönemin siparişinde daha az sayı seçersiniz. İki durumda da içinde bulunduğunuz dönem için iade yapılmaz.",
    ),
  },
  {
    q: t("İptal edebilir miyim?"),
    a: t(
      "Evet, dilediğiniz zaman. Ödediğiniz dönemin sonuna kadar kullanmaya devam edersiniz, yeni dönem için ücret alınmaz. Ödenmiş dönemin ücreti kural olarak iade edilmez.",
    ),
  },
  {
    q: t("Abonelik başlatmazsam verilerime ne olur?"),
    a: t(
      "Hesap kilitlenir ve ekibiniz giriş yapamaz. Firma sahibi 30 gün boyunca girip ödeme yapabilir ya da verilerinin kopyasını indirebilir.",
    ),
  },
];

function Questions({ slug }: { slug: string }) {
  return (
    <Block
      title={t("Karar vermeden önce")}
      note={t("Aklınıza takılan başka bir şey varsa bize yazın.")}
      icon={Headphones}
      action={
        <Button asChild size="sm" variant="secondary">
          <Link to={`/${slug}/destek`}>{t("Destek ekibine yazın")}</Link>
        </Button>
      }
      bodyClassName="px-4 py-1 sm:px-5"
    >
      <Accordion.Root type="multiple">
        {QUESTIONS.map(({ q, a }) => (
          <Accordion.Item key={q} value={q} className="border-border/70 not-last:border-b">
            <Accordion.Header>
              <Accordion.Trigger
                className={cn(
                  "group flex w-full items-center justify-between gap-4 rounded-control py-3.5 text-left text-sm font-medium",
                  focusRing,
                )}
              >
                {q}
                <ChevronDown className="size-4 shrink-0 text-foreground-muted transition-transform group-data-[state=open]:rotate-180" />
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content>
              <p className="max-w-prose pb-4 text-sm leading-relaxed text-foreground-muted">{a}</p>
            </Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </Block>
  );
}
