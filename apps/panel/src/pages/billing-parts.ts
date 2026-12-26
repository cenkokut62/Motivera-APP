import { dateLocale, t } from "@motivera/ui/i18n";
import { type CouponTerms, planFromRecord } from "@motivera/shared";
import { bffPost, supabase } from "../lib/supabase";

export type Plan = ReturnType<typeof planFromRecord>;

/** Answer of private.my_coupon: the discount Motivera gave this firm. Days are yyyy-mm-dd. */
export interface Coupon extends CouponTerms {
  name: string;
  state: "waiting" | "card" | "transfer";
  since: string | null;
  /** First day without it. */
  until: string | null;
}

export const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});

export const ERRORS: Record<number, string> = {
  0: t("Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin."),
  403: t("Aboneliği yalnızca Firma Sahibi yönetebilir."),
  404: t("Bu paket artık sunulmuyor. Sayfayı yenileyin."),
  409: t("Firmanızın zaten bir aboneliği var. Değişiklik için aboneliği yönetin."),
  502: t("Ödeme sayfası açılamadı. Biraz sonra tekrar deneyin."),
  503: t("Ödeme altyapısı şu an kullanılamıyor."),
};

export async function post<T>(path: string, body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<T & { error?: string; minSeats?: number }>(path, body, data.session?.access_token);
}
