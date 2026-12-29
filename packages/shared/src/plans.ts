import { phrase } from "./say";
import { z } from "zod";
import { FEATURE_KEYS, withNeeds } from "./features";
import { parseMoney } from "./input-format";

const whole = "Tam sayı girin";
const quota = z.number(whole).int(whole).min(0, "Negatif olamaz").max(1_000_000).nullable();
const price = (max: number) =>
  z.number("Fiyat girin, örn. 89,90").int().min(0, "Fiyat negatif olamaz").max(max);

/**
 * A package (BFF POST/PUT /v1/hq/plans). Prices are per employee, in kuruş (TRY minor unit);
 * a null quota means unlimited. Name length follows Polar's product name limit (3–64).
 */
export const planSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Paket adı en az 3 karakter olmalı")
    .max(50, "En fazla 50 karakter"),
  description: z.string().trim().max(500).nullable(),
  monthlyPrice: price(100_000_000),
  yearlyPrice: price(1_000_000_000),
  minSeats: z.number(whole).int(whole).min(1, "En az 1 kişi").max(100_000),
  storageGb: quota,
  smsPerMonth: quota,
  flowLimit: quota,
  /** What the package contains; the rest is closed for its firms. */
  features: z
    .array(z.enum(FEATURE_KEYS))
    .min(1, "En az bir modül seçin")
    .refine(
      (f) => withNeeds(f).length === new Set(f).size,
      "Seçilen modülün bağlı olduğu modül eksik",
    ),
  // How the price card presents it (panel, marketing site).
  tagline: z.string().trim().max(80, "En fazla 80 karakter").nullable(),
  badge: z.string().trim().max(24, "En fazla 24 karakter").nullable(),
  isFeatured: z.boolean(),
  sortOrder: z.number(whole).int(whole).min(0, "Negatif olamaz").max(999, "En fazla 999"),
  highlights: z
    .array(z.string().trim().min(1).max(80, "Her madde en fazla 80 karakter"))
    .max(8, "En fazla 8 madde"),
});

export type PlanInput = z.infer<typeof planSchema>;

/** Start a subscription (BFF POST /v1/tenants/:slug/billing/checkout, owner only). */
export const checkoutSchema = z.object({
  planId: z.uuid(),
  interval: z.enum(["month", "year"]),
  seats: z.number(whole).int(whole).min(1, "En az 1 kişi").max(100_000),
  /** Polar customers are unique by e-mail, so each tenant needs its own billing address. */
  billingEmail: z.email("Geçerli bir e-posta adresi girin"),
  /** The buyer accepted the distance sales contract and the refund terms (TERMS_VERSION). */
  acceptTerms: z.literal(true),
});

/** Change how many people a running card subscription covers (BFF POST /v1/tenants/:slug/billing/seats, owner only). */
export const seatsSchema = z.object({
  /** The count on the owner's screen: refused when it changed meanwhile. */
  from: z.number().int(),
  seats: checkoutSchema.shape.seats,
});

/** Roughly what more seats cost for the rest of a paid period, in kuruş (Polar counts by the second). */
export function restOfPeriod(amount: number, start: string, end: string, now = Date.now()) {
  const [a, b] = [new Date(start).getTime(), new Date(end).getTime()];
  return b > a ? Math.round(amount * Math.min(Math.max((b - now) / (b - a), 0), 1)) : 0;
}

/** Yearly price from the monthly one and a discount in percent, both per employee, in kuruş. */
export const yearlyFrom = (monthly: number, discount: number) =>
  Math.round(monthly * 12 * (1 - discount / 100));

/** The discount a yearly price means against twelve monthly ones, in percent with one decimal; negative when dearer. */
export const discountOf = (monthly: number, yearly: number) =>
  monthly > 0 ? Math.round((1 - yearly / (monthly * 12)) * 1000) / 10 : 0;

/** What a firm pays in one period; a package has a smallest billed headcount. */
export const periodTotal = (unitPrice: number, employees: number, minSeats: number) =>
  unitPrice * Math.max(employees, minSeats, 1);

/** Columns of public.plans, as a client reads them. */
export interface PlanRecord {
  id: string;
  name: string;
  description: string | null;
  monthly_price: number;
  yearly_price: number;
  min_seats: number;
  storage_gb: number | null;
  sms_per_month: number | null;
  flow_limit: number | null;
  is_active: boolean;
  features?: string[];
  tagline?: string | null;
  badge?: string | null;
  is_featured?: boolean;
  sort_order?: number;
  highlights?: string[];
}

/** Defaults cover the minutes between a deploy and its migration. */
export function planFromRecord(r: PlanRecord): PlanInput & { id: string; isActive: boolean } {
  const known = new Set<string>(r.features ?? FEATURE_KEYS);
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    monthlyPrice: r.monthly_price,
    yearlyPrice: r.yearly_price,
    minSeats: r.min_seats,
    storageGb: r.storage_gb,
    smsPerMonth: r.sms_per_month,
    flowLimit: r.flow_limit,
    isActive: r.is_active,
    features: FEATURE_KEYS.filter((f) => known.has(f)),
    tagline: r.tagline ?? null,
    badge: r.badge ?? null,
    isFeatured: r.is_featured ?? false,
    sortOrder: r.sort_order ?? 0,
    highlights: r.highlights ?? [],
  };
}

/** What anyone may read of a package (BFF GET /v1/plans, marketing site); no ids of any kind. */
export function publicPlan(r: PlanRecord) {
  const p = planFromRecord(r);
  return {
    name: p.name,
    tagline: p.tagline,
    badge: p.badge,
    isFeatured: p.isFeatured,
    monthlyPrice: p.monthlyPrice,
    yearlyPrice: p.yearlyPrice,
    minSeats: p.minSeats,
    storageGb: p.storageGb,
    smsPerMonth: p.smsPerMonth,
    flowLimit: p.flowLimit,
    features: p.features,
    highlights: p.highlights,
  };
}

export type PublicPlan = ReturnType<typeof publicPlan>;

/** "89,90" / "1.250" → kuruş; NaN when not a number. */
export function parseTl(text: string) {
  const n = parseMoney(text);
  return n === null ? Number.NaN : Math.round(n * 100);
}
export const tlText = (kurus: number) =>
  (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Polar's subscription status in words, with the badge colour. */
export const SUBSCRIPTION_STATUS: Record<
  string,
  { label: string; tone: "success" | "accent" | "warning" | "danger" | "neutral" }
> = {
  active: { label: "Aktif", tone: "success" },
  trialing: { label: "Deneme", tone: "accent" },
  past_due: { label: "Ödeme bekleniyor", tone: "warning" },
  incomplete: { label: "Ödeme tamamlanmadı", tone: "warning" },
  canceled: { label: "Sona erdi", tone: "neutral" },
  unpaid: { label: "Ödenmedi", tone: "danger" },
  incomplete_expired: { label: "Süresi doldu", tone: "neutral" },
};

/**
 * Last day (yyyy-mm-dd) of a period of whole months whose first day is `from`: 2026-12-24 and 1 month end on
 * 2027-01-23. A day the last month does not have ends with that month: 2027-01-31 and 1 month, 2027-02-28.
 */
export function lastPaidDay(from: string, months: number) {
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  const daysInMonth = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  const end = Date.UTC(y, m - 1 + months, d > daysInMonth ? daysInMonth : d - 1);
  return new Date(end).toISOString().slice(0, 10);
}

/** What a transfer for `months` months should amount to, in kuruş; a year has its own price. */
export const transferAmount = (
  plan: { monthlyPrice: number; yearlyPrice: number },
  seats: number,
  months: number,
) => (months % 12 === 0 ? plan.yearlyPrice * (months / 12) : plan.monthlyPrice * months) * seats;

/** Days a firm that pays by transfer goes on after its paid period (private.run_tenant_lifecycle). */
export const TRANSFER_GRACE_DAYS = 7;

/** A discount coupon (BFF POST /v1/hq/coupons). Its terms never change; the firm sees the name when it pays. */
export const couponSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Kupon adı en az 2 karakter olmalı")
      .max(60, "En fazla 60 karakter"),
    percent: z.number(whole).int(whole).min(1, "En az %1").max(99, "En fazla %99"),
    /** once: one payment; months: `months` months from the first one; forever: every payment. */
    duration: z.enum(["once", "months", "forever"]),
    months: z.number(whole).int(whole).min(1).max(36).nullable(),
  })
  .refine((c) => (c.duration === "months") === (c.months !== null), {
    path: ["months"],
    message: "Süre seçin",
  });

export type CouponInput = z.infer<typeof couponSchema>;
export type CouponTerms = Pick<CouponInput, "percent" | "duration" | "months">;

/** Months that do not fill a year do not count for a yearly card payment: Polar would discount the whole year. */
export const couponFits = (c: CouponTerms, interval: "month" | "year") =>
  c.duration !== "months" || interval === "month" || c.months! % 12 === 0;

/** "%20, tek ödemede" */
export const couponText = (c: CouponTerms) => {
  const percent = c.percent;
  if (c.duration === "once") return phrase("%{percent}, tek ödemede", { percent });
  if (c.duration === "forever") return phrase("%{percent}, her ödemede", { percent });
  return phrase("%{percent}, {count} ay boyunca", { percent, count: c.months ?? 0 });
};

/** A price in kuruş after the coupon. */
export const withCoupon = (amount: number, percent: number) =>
  amount - Math.round((amount * percent) / 100);

/**
 * What the coupon takes off a transfer that pays `months` months from `from`, in kuruş. A coupon counted in months
 * only covers the ones it has left: `until` is the first day without it, null before its first use.
 */
export function transferDiscount(
  coupon: CouponTerms & { until: string | null },
  amount: number,
  months: number,
  from: string,
) {
  let covered = months;
  if (coupon.duration === "months") {
    covered = 0;
    while (
      covered < months &&
      (coupon.until ? lastPaidDay(from, covered + 1) <= coupon.until : covered < coupon.months!)
    )
      covered++;
  }
  return Math.round((amount * coupon.percent * covered) / (100 * months));
}
