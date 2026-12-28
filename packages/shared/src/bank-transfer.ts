import { z } from "zod";
import { isValidIban, normalizeIban } from "./payroll";

/** Banks by the code inside a Turkish IBAN (characters 5-9), with the monogram shown when there is no logo. */
export const BANKS: Record<string, { name: string; short: string }> = {
  "00010": { name: "Ziraat Bankası", short: "ZB" },
  "00012": { name: "Halkbank", short: "HB" },
  "00015": { name: "VakıfBank", short: "VB" },
  "00046": { name: "Akbank", short: "AK" },
  "00062": { name: "Garanti BBVA", short: "GB" },
  "00064": { name: "Türkiye İş Bankası", short: "İŞ" },
  "00067": { name: "Yapı Kredi", short: "YK" },
  "00111": { name: "QNB", short: "QN" },
  "00134": { name: "DenizBank", short: "DB" },
  "00205": { name: "Kuveyt Türk", short: "KT" },
};

/** The known bank an IBAN belongs to, if any. */
export const ibanBank = (iban: string) => BANKS[normalizeIban(iban).slice(4, 9)];

/** Turkish tax number (VKN): 10 digits with a check digit. Mirrors private.valid_tax_no. */
export function isValidTaxNo(v: string): boolean {
  if (!/^\d{10}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const t = (Number(v[i]) + 9 - i) % 10;
    const m = (t * 2 ** (9 - i)) % 9;
    sum += t && !m ? 9 : m;
  }
  return (10 - (sum % 10)) % 10 === Number(v[9]);
}

/** A Motivera bank account (HQ, BFF POST /v1/hq/bank-accounts). */
export const bankAccountSchema = z
  .object({
    id: z.uuid().nullable(),
    iban: z
      .string()
      .transform(normalizeIban)
      .refine(isValidIban, "IBAN geçerli değil. TR ile başlayan 26 karakteri kontrol edin"),
    bankName: z.string().trim().min(2, "Banka seçin").max(80),
    branch: z.string().trim().max(80, "En fazla 80 karakter"),
    holder: z
      .string()
      .trim()
      .min(2, "Hesap sahibinin unvanını girin")
      .max(200, "En fazla 200 karakter"),
    active: z.boolean(),
  })
  .refine(
    (a) => {
      const bank = ibanBank(a.iban);
      return !bank || bank.name === a.bankName;
    },
    { path: ["bankName"], message: "IBAN başka bir bankaya ait" },
  );

export type BankAccountInput = z.infer<typeof bankAccountSchema>;

export const TRANSFER_MONTHS = [1, 3, 6, 12] as const;

/** The owner reports a payment (BFF POST /v1/tenants/:slug/billing/transfer-notice). Amount in kuruş. */
export const transferNoticeSchema = z.object({
  orderId: z.uuid(),
  amount: z.number().int().min(1).max(100_000_000_000),
  sender: z.string().trim().min(2).max(200),
  sendingBank: z.string().trim().min(2).max(80),
  paidOn: z.iso.date(),
  paidTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  receiptPath: z.string().max(200),
  codeWritten: z.boolean(),
  note: z.string().trim().max(500),
});

export type TransferNoticeInput = z.infer<typeof transferNoticeSchema>;

/** HQ decides about a reported payment (BFF POST /v1/hq/transfers/:id/…). */
export const transferApproveSchema = z.object({ from: z.iso.date() });
export const transferRejectSchema = z.object({
  reason: z.string().trim().min(3, "Gerekçe en az 3 karakter olmalı").max(300),
});
export const transferInvoiceSchema = z.object({
  number: z.string().trim().min(3, "Fatura numarasını girin").max(40),
  path: z.string().max(200),
});

/** Why money goes back (private.refunds.reason). */
export const REFUND_REASONS = {
  duplicate: "Mükerrer ödeme",
  excess: "Fazla ödeme",
  rejected: "Reddedilen bildirim",
  withdrawal: "Cayma",
  defect: "Hizmet kusuru",
} as const;
export type RefundReason = keyof typeof REFUND_REASONS;

/** The refund left the bank (BFF POST /v1/hq/refunds/:id/sent). */
export const refundSentSchema = z.object({ sentOn: z.iso.date() });
