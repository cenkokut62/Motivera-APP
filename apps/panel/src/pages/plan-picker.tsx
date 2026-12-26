import { rich, t } from "@motivera/ui/i18n";
import {
  CORE_FEATURES,
  FEATURES,
  PACKAGE_MODULES,
  couponFits,
  couponText,
  discountOf,
  withCoupon,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  Checkbox,
  Field,
  Input,
  PlanContents,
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
  ShieldCheck,
  Tag,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { type Coupon, ERRORS, type Plan, post } from "./billing-parts";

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
const priceOf = (p: Plan, i: Interval) => (i === "month" ? p.monthlyPrice : p.yearlyPrice);
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Packages, the order and Polar's payment form. */
export function PlanPicker({
  plans,
  staff,
  seats: current = 1,
  coupon,
  onPaid,
}: {
  plans: Plan[];
  /** People on the payroll: the subscription covers at least these. */
  staff: number;
  /** The headcount paid for until now. */
  seats?: number;
  /** The discount a new card subscription starts with. */
  coupon: Coupon | null;
  onPaid: () => void;
}) {
  const { slug, email } = usePanel();
  const [interval, setInterval] = useState<Interval>("month");
  const first = plans.find((p) => p.isFeatured) ?? plans[0];
  const [planId, setPlanId] = useState(first?.id ?? "");
  const plan = plans.find((p) => p.id === planId);
  const [seats, setSeats] = useState(String(Math.max(first?.minSeats ?? 1, current, staff)));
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
  const form = useRef<HTMLElement>(null);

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
  const off = coupon && couponFits(coupon, interval) ? coupon : null;
  const full = unit * count;
  const total = off ? withCoupon(full, off.percent) : full;
  const saved = (plan.monthlyPrice * 12 - plan.yearlyPrice) * count;
  const bestOff = Math.max(...plans.map((p) => discountOf(p.monthlyPrice, p.yearlyPrice)));

  async function pay() {
    if (!plan) return;
    const next: typeof errors = {};
    if (!valid || count < minSeats)
      next.seats =
        staff >= plan.minSeats
          ? t("{count} personeliniz var, daha azı seçilemez", { count: staff })
          : t("Bu pakette en az {minSeats} çalışan seçilmeli", { minSeats });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail.trim()))
      next.billingEmail = t("Geçerli bir e-posta adresi girin");
    if (!accepted) next.accepted = t("Devam etmek için sözleşmeyi ve iade koşullarını onaylayın");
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
      return setErrors({
        seats: t("En az {minSeats} çalışan seçilmeli", { minSeats: data.minSeats }),
      });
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
      <Sum
        label={t("{count} çalışan × {x}", { count, x: formatKurus(unit) })}
        value={formatKurus(full)}
      />
      {off && (
        <Sum
          label={`${off.name} (${couponText(off)})`}
          value={`−${formatKurus(full - total)}`}
          good
        />
      )}
      <div className="mt-1 flex items-end justify-between gap-3 border-t border-border/70 pt-3">
        <dt className="pb-1 font-medium">{t("Ödenecek", undefined, "due")}</dt>
        <dd className="text-right">
          <span className="font-heading text-[1.75rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">
            {formatKurus(total)}
          </span>
          <span className="text-foreground-muted"> / {per}</span>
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
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem] xl:grid-rows-[auto_1fr]">
      <section aria-labelledby="packages" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="packages" className="font-heading text-xl font-semibold tracking-[-0.015em]">
            {t("Ekibinize uyan paketi seçin")}
          </h2>
          <div
            role="radiogroup"
            aria-label={t("Ödeme dönemi")}
            className="inline-flex w-fit rounded-full border border-border bg-card p-1"
          >
            {(["month", "year"] as const).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={interval === i}
                onClick={() => setInterval(i)}
                className={cn(
                  "flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors",
                  focusRing,
                  interval === i
                    ? "bg-background text-foreground shadow-(--shadow-control)"
                    : "text-foreground-muted hover:text-foreground",
                )}
              >
                {i === "month" ? t("Aylık") : t("Yıllık")}
                {i === "year" && bestOff > 0 && (
                  <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
                    {plans.length > 1
                      ? t("%{x} varan indirim", { x: bestOff.toLocaleString("tr-TR") })
                      : t("%{x} indirim", { x: bestOff.toLocaleString("tr-TR") })}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div
          role="radiogroup"
          aria-label={t("Paket")}
          className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))]"
        >
          {plans.map((p) => (
            <PlanOption
              key={p.id}
              plan={p}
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
      </section>

      <Block
        title={t("Siparişiniz")}
        note={
          interval === "month"
            ? t("{name}, aylık ödeme", { name: plan.name })
            : t("{name}, yıllık ödeme", { name: plan.name })
        }
        icon={CreditCard}
        className="xl:sticky xl:top-6 xl:col-start-2 xl:row-span-2 xl:row-start-1"
        bodyClassName={blockBodyClass}
      >
        <Field
          label={t("Çalışan sayısı")}
          error={errors.seats}
          hint={t("Şu an {staff} personeliniz var. Yeni alımlar için fazlasını seçebilirsiniz.", {
            staff,
          })}
        >
          {(p) => (
            <span className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t("Bir kişi azalt")}
                disabled={!valid || count <= minSeats}
                onClick={() => setSeats(String(count - 1))}
              >
                <Minus />
              </Button>
              <Input
                {...p}
                type="number"
                min={minSeats}
                inputMode="numeric"
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
                className="text-center font-semibold tabular-nums"
              />
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t("Bir kişi artır")}
                onClick={() => setSeats(String((valid ? count : minSeats) + 1))}
              >
                <Plus />
              </Button>
            </span>
          )}
        </Field>
        <Field
          label={t("Fatura e-postası")}
          error={errors.billingEmail}
          hint={t("Birden fazla firmanız varsa her biri için ayrı adres kullanın.")}
        >
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="email"
              value={billingEmail}
              onChange={(e) => setBillingEmail(e.target.value)}
            />
          )}
        </Field>
        {coupon && !off && (
          <p className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm">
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
        {valid && saved > 0 && !coupon && (
          <p
            role="status"
            className="rounded-control bg-success/10 px-3.5 py-2.5 text-[0.8125rem] font-medium text-success"
          >
            {interval === "year"
              ? t("Aylık ödemeye göre yılda {x} daha az ödersiniz.", { x: formatKurus(saved) })
              : t("Yıllık ödeseniz yılda {x} daha az ödersiniz.", { x: formatKurus(saved) })}
          </p>
        )}
        <div className="flex flex-col gap-1">
          <div className="flex items-start gap-3">
            <Checkbox
              id="accept-terms"
              checked={accepted}
              onCheckedChange={(v) => setAccepted(v === true)}
              aria-invalid={Boolean(errors.accepted)}
              aria-describedby={errors.accepted ? "accept-terms-error" : undefined}
              className="mt-0.5"
            />
            <label htmlFor="accept-terms" className="text-[0.8125rem] leading-normal">
              {rich("{terms}’ni, {delivery}’nı okudum ve kabul ediyorum.", {
                terms: (
                  <LegalLink slug="mesafeli-satis-sozlesmesi">
                    {t("Ön bilgilendirmeyi ve Mesafeli Satış Sözleşmesi")}
                  </LegalLink>
                ),
                delivery: (
                  <LegalLink slug="teslimat-iade">{t("Teslimat ve İade Koşulları")}</LegalLink>
                ),
              })}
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
        {alert && <Alert>{alert}</Alert>}
        <Button size="lg" className="w-full" disabled={busy} onClick={() => void pay()}>
          {busy ? t("Ödeme formu hazırlanıyor…") : t("Ödemeye geç")}
        </Button>
        <p className="text-xs leading-relaxed text-foreground-muted">
          {t(
            "Ödeme formunda siparişi onaylamanız ödeme yükümlülüğü doğurur. Abonelik, iptal edilene kadar her {per} sonunda yenilenir.",
            { per },
          )}
        </p>
        <Promises />
      </Block>

      <div className="flex min-w-0 flex-col gap-5">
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
      </div>
    </div>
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
  interval,
  count,
  selected,
  onSelect,
}: {
  plan: Plan;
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
        "flex min-w-0 flex-col gap-5 rounded-shell border p-5 text-left transition-[border-color,box-shadow,background-color] sm:p-6",
        focusRing,
        selected
          ? "border-primary bg-background shadow-shell ring-1 ring-primary"
          : "border-border bg-card hover:border-border-strong/60",
      )}
    >
      <span className="flex w-full items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-1">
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
      <span className="flex flex-col gap-2 border-t border-border/70 pt-4">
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
      "Ödediğiniz gün. Ödeme onaylandıktan sonra birkaç dakika içinde firma hesabınıza tanımlanır, kurduğunuz hiçbir şey değişmez.",
    ),
  },
  {
    q: t("Yeni personel alırsam ne olur?"),
    a: t(
      "Abonelik kendiliğinden büyür. Aylık ödemede kalan günlerin farkı sonraki faturanıza eklenir, yıllık ödemede kartınızdan alınır.",
    ),
  },
  {
    q: t("Personel sayım azalırsa?"),
    a: t(
      "Kişi sayısını bu sayfadan azaltırsınız, yeni sayı sonraki yenilemede geçerli olur. İçinde bulunduğunuz dönem için iade yapılmaz.",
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
      {QUESTIONS.map(({ q, a }) => (
        <details key={q} className="group border-border/70 not-last:border-b">
          <summary
            className={cn(
              "flex cursor-pointer list-none items-center justify-between gap-4 rounded-control py-3.5 text-sm font-medium [&::-webkit-details-marker]:hidden",
              focusRing,
            )}
          >
            {q}
            <ChevronDown className="size-4 shrink-0 text-foreground-muted transition-transform group-open:rotate-180" />
          </summary>
          <p className="max-w-prose pb-4 text-sm leading-relaxed text-foreground-muted">{a}</p>
        </details>
      ))}
    </Block>
  );
}
