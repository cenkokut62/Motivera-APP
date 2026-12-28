import { z } from "zod";
import { RESERVED_TENANT_SLUGS, tenantSlugSchema } from "./tenant-slug";

// Decision doc §14.1. Values are stable English codes; labels are what the form shows.
export const EMPLOYEE_RANGES = {
  "1-10": "1–10",
  "11-50": "11–50",
  "51-200": "51–200",
  "201-500": "201–500",
  "500+": "500+",
} as const;

// Approved 2026-12-14. Sector-based templates (doc §14.2) key off these codes; never rename a code.
export const SECTORS = {
  manufacturing: "Üretim ve sanayi",
  food: "Gıda ve içecek",
  textile: "Tekstil ve hazır giyim",
  agriculture: "Tarım",
  retail: "Perakende ve mağazacılık",
  logistics: "Lojistik ve taşımacılık",
  construction: "İnşaat",
  healthcare: "Sağlık",
  education: "Eğitim",
  hospitality: "Turizm, otel ve restoran",
  technology: "Yazılım ve teknoloji",
  finance: "Finans ve sigorta",
  services: "Danışmanlık ve hizmet",
  other: "Diğer",
} as const;

export const SIGNUP_TITLES = {
  hr: "İK",
  manager: "Yönetici",
  owner: "Sahip",
  other: "Diğer",
} as const;

export const REFERRAL_SOURCES = {
  search: "Arama motoru",
  social: "Sosyal medya",
  referral: "Tavsiye",
  event: "Etkinlik",
  ad: "Reklam",
  other: "Diğer",
} as const;

// Bump when the terms / KVKK notice text changes; stored with each signup (doc §17).
// Must equal `version` in apps/site/content/legal/*.md (the site build fails otherwise).
export const TERMS_VERSION = "2.3";

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

/** Normalizes Turkish mobile numbers to +905XXXXXXXXX; returns null if not a +90 mobile. */
export function normalizeTrMobile(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  const local = digits.startsWith("90")
    ? digits.slice(2)
    : digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  return /^5\d{9}$/.test(local) ? `+90${local}` : null;
}

// Mirrors supabase/config.jsonc: minimum_password_length 10, lower_upper_letters_digits.
export const passwordSchema = z
  .string()
  .min(10, "Şifre en az 10 karakter olmalı")
  .max(72, "Şifre en fazla 72 karakter olabilir")
  .regex(/[a-z]/, "Şifrede en az bir küçük harf olmalı")
  .regex(/[A-Z]/, "Şifrede en az bir büyük harf olmalı")
  .regex(/\d/, "Şifrede en az bir rakam olmalı");

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Adınızı ve soyadınızı yazın").max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Geçerli bir e-posta adresi yazın")),
  phone: z.string().transform((v, ctx) => {
    const n = normalizeTrMobile(v);
    if (!n)
      ctx.addIssue({
        code: "custom",
        message: "Türkiye cep telefonu numarası yazın (5XX XXX XX XX)",
      });
    return n ?? v;
  }),
  password: passwordSchema,
  companyName: z.string().trim().min(2, "Firma adını yazın").max(200),
  slug: tenantSlugSchema,
  employeeRange: z.enum(keys(EMPLOYEE_RANGES), "Çalışan sayısını seçin"),
  sector: z.enum(keys(SECTORS), "Sektörü seçin"),
  title: z.enum(keys(SIGNUP_TITLES), "Unvanınızı seçin"),
  referralSource: z.enum(keys(REFERRAL_SOURCES)).optional(),
  acceptTerms: z.literal(true, "Devam etmek için koşulları onaylayın"),
  marketingConsent: z.boolean(),
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
  // Honeypot (doc §16): hidden from people, bots fill it.
  website: z.string().optional(),
});

/** HQ opens a firm by inviting its owner (BFF POST /v1/hq/tenant-invites). */
export const tenantInviteSchema = z.object({
  companyName: signupSchema.shape.companyName,
  slug: tenantSlugSchema,
  ownerName: z.string().trim().min(2, "Firma sahibinin adını ve soyadını yazın").max(100),
  ownerEmail: signupSchema.shape.email,
});

/** The invited owner's own part (BFF POST /v1/auth/tenant-invite/accept). */
export const acceptInviteSchema = signupSchema
  .pick({
    fullName: true,
    phone: true,
    password: true,
    employeeRange: true,
    sector: true,
    title: true,
    acceptTerms: true,
    marketingConsent: true,
    turnstileToken: true,
  })
  .extend({ token: z.string().min(20).max(100) });
/** Somebody who already has an account: their password as it is, and no name. */
export const acceptInviteAccountSchema = acceptInviteSchema
  .omit({ fullName: true })
  .extend({ password: z.string().min(1, "Şifrenizi yazın").max(72) });

export type AcceptInviteData = z.output<typeof acceptInviteSchema>;

export type SignupInput = z.input<typeof signupSchema>;
export type SignupData = z.output<typeof signupSchema>;

const TR_MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", i: "i", ö: "o", ş: "s", ü: "u" };
const LEGAL_SUFFIX = /(?:-(?:a-s|as|ltd|sti|san|tic|ve|anonim|limited|sirketi))+$/;

/** Slug suggestion from a company name (doc §14.1): "Demir Lojistik A.Ş." -> "demir-lojistik". */
export function suggestTenantSlug(companyName: string): string {
  let s = companyName
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıiöşü]/g, (ch) => TR_MAP[ch] ?? ch)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  s = s.replace(LEGAL_SUFFIX, "").slice(0, 63).replace(/-+$/g, "");
  if (s.length < 3 || (RESERVED_TENANT_SLUGS as readonly string[]).includes(s))
    s = `${s || "firma"}-ik`;
  return s;
}
