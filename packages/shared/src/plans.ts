import { z } from "zod";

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
