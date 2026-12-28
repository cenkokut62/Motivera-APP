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

export interface InvoiceInfo {
  company_type: string | null;
  legal_name: string | null;
  tax_no: string | null;
  tax_office: string | null;
  billing_email: string | null;
  province: string | null;
  district: string | null;
  address: string | null;
  national_id_mask: string | null;
}

export interface TransferNotice {
  id: string;
  order_id: string;
  status: "pending" | "review" | "approved" | "rejected";
  code: string;
  plan: string;
  months: number;
  seats: number;
  expected: number;
  amount: number;
  paid_on: string;
  submitted_at: string;
  reject_reason: string | null;
  hold_until: string | null;
  invoice_no: string | null;
  invoice_path: string | null;
  voided: boolean;
}

export interface BankAccount {
  id: string;
  iban: string;
  bank_name: string;
  branch: string | null;
  holder: string;
}

/** Answer of private.my_transfer: what the owner needs to pay by bank transfer. */
export interface Transfer {
  banks: BankAccount[];
  invoice: InvoiceInfo | null;
  /** Invoice fields that are missing or wrong; nothing can be paid while there are any. */
  problems: string[];
  card_running: boolean;
  blocked: boolean;
  next_from: string;
  staff: number;
  /** The newest order still waiting for its money. */
  order: { id: string; code: string; plan_id: string; months: number; seats: number } | null;
  notices: TransferNotice[];
}

export const waitingNotice = (notices: TransferNotice[]) =>
  notices.find((n) => n.status === "pending" || n.status === "review");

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
