import { z } from "zod";
import { passwordSchema } from "./signup";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Geçerli bir e-posta adresi yazın"));

/** Panel and HQ sign-in (BFF POST /v1/auth/login, /v1/auth/hq/login). The password is not re-validated: old passwords may predate the rules. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Şifrenizi yazın").max(72),
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** Password reset request (BFF POST /v1/auth/recover, /v1/auth/hq/recover). */
export const recoverSchema = z.object({
  email: emailSchema,
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** New password on the reset page (panel, Supabase updateUser). */
export const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Şifreler aynı değil",
  });

/** "Şifremi değiştir" on Profilim (BFF POST /v1/auth/change-password, PR 2.4d). */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Mevcut şifrenizi yazın").max(128),
    password: passwordSchema,
    confirm: z.string(),
    turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Şifreler aynı değil" })
  .refine((v) => v.password !== v.currentPassword, {
    path: ["password"],
    message: "Yeni şifre mevcut şifreden farklı olmalı",
  });

/** "Sahipliği devret" (BFF POST /v1/auth/owner-transfer): the owner's own password, checked like a sign-in. */
export const ownerTransferSchema = z.object({
  slug: z.string().min(1).max(100),
  employeeId: z.uuid("Yeni sahibi seçin"),
  password: z.string().min(1, "Şifrenizi yazın").max(128),
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** First sign-in after a temporary code (BFF POST /v1/auth/set-password): the ticket from login. */
export const setPasswordSchema = z.object({
  ticket: z.string().regex(/^[\w-]{43}$/),
  password: passwordSchema,
});

const mobilePhone = z.string().regex(/^\+[1-9]\d{7,14}$/, "Geçerli bir telefon numarası yazın");

/** Mobile sign-in (BFF POST /v1/auth/mobile/login): the password, or the 6-digit temporary code. */
export const mobileLoginSchema = z.object({
  phone: mobilePhone,
  password: z.string().min(1, "Şifrenizi yazın").max(128),
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
});

/** "Kodu tekrar gönder" on mobile (BFF POST /v1/auth/mobile/resend-code). */
export const resendCodeSchema = z.object({
  phone: mobilePhone,
  turnstileToken: z.string().min(1, "Güvenlik doğrulamasını tamamlayın"),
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
