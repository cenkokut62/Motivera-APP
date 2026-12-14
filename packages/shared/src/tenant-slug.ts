import { z } from "zod";

// Decision doc §3: slugs that tenants can never take.
export const RESERVED_TENANT_SLUGS = [
  "hq",
  "admin",
  "api",
  "login",
  "app",
  "m",
  "www",
  "destek",
  "giris",
  "kayit",
  "sifre",
  "dogrula",
  "sifre-yenile",
  "sifremi-unuttum",
  "davet",
] as const;

// Also enforced by the tenants_slug_not_reserved check in the DB; sync.test.ts keeps both lists equal.
export const tenantSlugSchema = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/, "Geçersiz firma adresi")
  .refine((s) => !(RESERVED_TENANT_SLUGS as readonly string[]).includes(s), "Bu adres ayrılmış");
