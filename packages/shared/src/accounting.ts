/** One month of money for the accountant: bank transfers from our database, card sales from Polar. Kuruş. */

import { REFUND_REASONS, type RefundReason } from "./bank-transfer";

/** Polar's side, as the BFF hands it over. */
export interface CardExport {
  orders: {
    id: string;
    at: string;
    subscriptionId: string | null;
    invoice: string | null;
    billingName: string | null;
    taxId: string | null;
    currency: string;
    net: number;
    tax: number;
    total: number;
  }[];
  /** Sales of earlier months that a refund of this month belongs to. */
  earlier: CardExport["orders"];
  refunds: {
    at: string;
    orderId: string;
    subscriptionId: string | null;
    currency: string;
    amount: number;
    tax: number;
  }[];
}

interface TransferLine {
  on: string;
  tenant: string;
  legal_name: string | null;
  tax_no: string | null;
  invoice_no: string | null;
  plan?: string;
  amount: number;
  /** Refunds only. */
  reason?: RefundReason;
  /** Refunds only: the money paid back is also in the file as taken. */
  recorded?: boolean;
  /** Transfers only: on the bank statement but in no payment record. */
  surplus?: boolean;
}

/** private.hq_accounting_export(). */
export interface TransferExport {
  transfers: TransferLine[];
  refunds: TransferLine[];
  cards: { subscription_id: string; tenant: string }[];
}

export interface AccountingRow {
  /** yyyy-mm-dd, Istanbul. */
  on: string;
  channel: "Havale" | "Kart";
  kind: "Tahsilat" | "İade";
  tenant: string;
  legalName: string;
  taxNo: string;
  invoice: string;
  plan: string;
  /** Why money went back, or why a collection has no payment record. */
  reason: string;
  currency: string;
  /** Null for transfers: their VAT is on the invoice Motivera writes. */
  net: number | null;
  tax: number | null;
  total: number;
}

const istanbul = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });
/** An eleven digit number is a person's identity number; it does not go into the file. */
const taxNo = (v: string | null | undefined) => (v && !/^\d{11}$/.test(v) ? v : "");

export function accountingRows(db: TransferExport, card: CardExport): AccountingRow[] {
  const firm = new Map(db.cards.map((c) => [c.subscription_id, c.tenant]));
  const orders = new Map([...card.earlier, ...card.orders].map((o) => [o.id, o]));
  const transfer = (l: TransferLine, sign: 1 | -1): AccountingRow => ({
    on: l.on,
    channel: "Havale",
    kind: sign === 1 ? "Tahsilat" : "İade",
    tenant: l.tenant,
    legalName: l.legal_name ?? "",
    taxNo: taxNo(l.tax_no),
    invoice: l.invoice_no ?? "",
    plan: l.plan ?? "",
    reason: l.reason
      ? REFUND_REASONS[l.reason] + (l.recorded ? "" : " (tahsilatı bu kayıtlarda yok)")
      : l.surplus
        ? "Kayda alınmayan giriş (banka ekstresinden)"
        : "",
    currency: "TRY",
    net: null,
    tax: null,
    total: sign * l.amount,
  });
  return [
    ...db.transfers.map((l) => transfer(l, 1)),
    ...db.refunds.map((l) => transfer(l, -1)),
    ...card.orders.map((o): AccountingRow => ({
      on: istanbul.format(new Date(o.at)),
      channel: "Kart",
      kind: "Tahsilat",
      tenant: firm.get(o.subscriptionId ?? "") ?? "",
      legalName: o.billingName ?? "",
      taxNo: taxNo(o.taxId),
      invoice: o.invoice ?? "",
      plan: "",
      reason: "",
      currency: o.currency.toUpperCase(),
      net: o.net,
      tax: o.tax,
      total: o.total,
    })),
    ...card.refunds.map((r): AccountingRow => {
      const o = orders.get(r.orderId);
      return {
        on: istanbul.format(new Date(r.at)),
        channel: "Kart",
        kind: "İade",
        tenant: firm.get(r.subscriptionId ?? "") ?? "",
        legalName: o?.billingName ?? "",
        taxNo: taxNo(o?.taxId),
        invoice: o?.invoice ?? "",
        plan: "",
        reason: "",
        currency: r.currency.toUpperCase(),
        net: -r.amount,
        tax: -r.tax,
        total: -(r.amount + r.tax),
      };
    }),
  ].sort((a, b) => a.on.localeCompare(b.on));
}
