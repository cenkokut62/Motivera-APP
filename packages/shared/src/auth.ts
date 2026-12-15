import { z } from "zod";
import { passwordSchema } from "./signup";
import { tenantSlugSchema } from "./tenant-slug";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Geçerli bir e-posta adresi yazın"));

/** Panel sign-in (BFF POST /v1/auth/login). The password is not re-validated: old passwords may predate the rules. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Şifrenizi yazın").max(72),
  slug: tenantSlugSchema,
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** Password reset request (BFF POST /v1/auth/recover). */
export const recoverSchema = z.object({
  email: emailSchema,
  slug: tenantSlugSchema,
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** New password on the reset page (panel, Supabase updateUser). */
export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Şifreler aynı değil",
  });

/**
 * Panel access from a personnel card (BFF POST /v1/tenants/:slug/employees/:employeeId/access).
 * At least one role must hold panel.access; the BFF checks that.
 */
export const cardInviteSchema = z.object({
  email: emailSchema,
  roleIds: z.array(z.uuid()).min(1, "En az bir rol seçin").max(20),
});

/** Invitation acceptance (BFF POST /v1/tenants/:slug/invitations/accept): the e-mailed token. */
export const acceptInviteSchema = z.object({ token: z.string().regex(/^[\w-]{43}$/) });

/** First sign-in after a temporary code (BFF POST /v1/auth/set-password): the ticket from login. */
export const setPasswordSchema = z.object({
  ticket: z.string().regex(/^[\w-]{43}$/),
  password: passwordSchema,
});

/** Mobile sign-in with the temporary code (BFF POST /v1/auth/temp-login). */
export const tempLoginSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/, "Geçerli bir telefon numarası yazın"),
  code: z.string().regex(/^\d{6}$/, "6 haneli kodu yazın"),
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** HQ staff invite (BFF POST /v1/hq/staff/invitations). */
export const inviteSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2, "Adını ve soyadını yazın").max(100),
  roleIds: z.array(z.uuid()).max(20),
});

/** HQ sign-in (BFF POST /v1/auth/hq/login): same rules, no tenant. */
export const hqLoginSchema = loginSchema.omit({ slug: true });

/** HQ password reset request (BFF POST /v1/auth/hq/recover). */
export const hqRecoverSchema = recoverSchema.omit({ slug: true });
