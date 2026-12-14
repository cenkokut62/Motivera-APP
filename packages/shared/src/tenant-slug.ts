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
] as const;

// shortcut: the reserved list is enforced only in app code, not in the DB; move it to a DB check when tenant signup lands.
export const tenantSlugSchema = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/, "Geçersiz firma adresi")
  .refine((s) => !(RESERVED_TENANT_SLUGS as readonly string[]).includes(s), "Bu adres ayrılmış");
