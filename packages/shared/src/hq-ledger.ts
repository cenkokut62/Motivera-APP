/** HQ payments ledger: one list out of bank transfers (our database) and card payments (Polar). Amounts in kuruş. */

export interface LedgerFirm {
  tenant_id: string;
  tenant: string;
}

/** private.hq_payments(); days are yyyy-mm-dd. */
export interface HqPayments {
  month_transfer: number;
  uninvoiced: number;
  pending: (LedgerFirm & {
    id: string;
    code: string;
    plan: string;
    amount: number;
    paid_on: string;
  })[];
  refunds: { count: number; amount: number } | null;
  transfers: (LedgerFirm & {
    id: string;
    notice_id: string | null;
    amount: number;
    paid_on: string;
    plan: string;
    seats: number;
    code: string | null;
    invoiced: boolean | null;
  })[];
  due: (LedgerFirm & {
    provider: "polar" | "transfer";
    subscription_id: string | null;
    plan: string | null;
    seats: number;
    on: string;
    late: boolean;
    amount: number | null;
  })[];
  cards: (LedgerFirm & { subscription_id: string })[];
}

/** A Polar payment as the BFF returns it. */
export interface LedgerCardOrder {
  id: string;
  subscriptionId: string;
  at: string;
  status: string;
  amount: number;
  refunded: number;
  invoice: string | null;
}

export type LedgerKind = "paid" | "waiting" | "late";
export interface LedgerEntry extends LedgerFirm {
  key: string;
  kind: LedgerKind;
  /** The day paid, or the day it is due. */
  on: string;
  amount: number | null;
  detail: string;
  label: string;
  tone: "success" | "warning" | "danger" | "accent" | "neutral";
  /** A paid bank transfer whose invoice has not been sent. */
  uninvoiced?: boolean;
  /** The report to open for this line. */
  noticeId?: string;
  /** A subscription that renews, ends or is unpaid. */
  due?: boolean;
}

/** Polar's order statuses in which the money was taken. */
const COLLECTED: Record<string, [label: string, tone: LedgerEntry["tone"]]> = {
  paid: ["Ödendi", "success"],
  partially_refunded: ["Kısmen iade edildi", "accent"],
  refunded: ["İade edildi", "accent"],
};

export const istanbulDay = (at: string | number | Date) =>
  new Date(at).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });

/** What Polar took in a month ("2026-12"), refunds taken off. */
export const cardCollected = (cards: LedgerCardOrder[], month: string) =>
  cards
    .filter((o) => o.status in COLLECTED && istanbulDay(o.at).startsWith(month))
    .reduce((sum, o) => sum + o.amount - o.refunded, 0);

const via = { polar: "Kart", transfer: "Havale" };

/** Reports waiting for HQ, then what is late or coming, then what was paid, newest first. */
export function ledgerEntries(data: HqPayments, cards: LedgerCardOrder[] = []): LedgerEntry[] {
  const firms = new Map(data.cards.map((c) => [c.subscription_id, c]));
  const card = cards
    // A void order was never owed.
    .filter((o) => o.status !== "void")
    .map((o): LedgerEntry => {
      const firm = firms.get(o.subscriptionId);
      const [label, tone] = COLLECTED[o.status] ?? ["Tahsil edilemedi", "danger"];
      return {
        key: o.id,
        kind: o.status in COLLECTED ? "paid" : "late",
        tenant_id: firm?.tenant_id ?? "",
        tenant: firm?.tenant ?? "Firma bulunamadı",
        on: istanbulDay(o.at),
        amount: o.amount,
        detail: ["Kart", o.invoice].filter(Boolean).join(" · "),
        label,
        tone,
      };
    });
  const transfers = data.transfers.map((p): LedgerEntry => ({
    key: p.id,
    kind: "paid",
    tenant_id: p.tenant_id,
    tenant: p.tenant,
    on: p.paid_on,
    amount: p.amount,
    detail: [p.plan, `${p.seats} kişi`, "Havale", p.code].filter(Boolean).join(" · "),
    label: "Ödendi",
    tone: "success",
    ...(p.invoiced === false && { uninvoiced: true, noticeId: p.notice_id! }),
  }));
  const pending = data.pending.map((n): LedgerEntry => ({
    key: n.id,
    kind: "waiting",
    tenant_id: n.tenant_id,
    tenant: n.tenant,
    on: n.paid_on,
    amount: n.amount,
    detail: `${n.plan} · Havale · ${n.code}`,
    label: "Onay bekliyor",
    tone: "warning",
    noticeId: n.id,
  }));
  const due = data.due
    // A failed card payment already stands in the list as its own line.
    .filter(
      (s) =>
        !s.late ||
        !card.some(
          (e) =>
            e.kind === "late" &&
            cards.find((o) => o.id === e.key)?.subscriptionId === s.subscription_id,
        ),
    )
    .map((s): LedgerEntry => ({
      key: `due-${s.tenant_id}`,
      kind: s.late ? "late" : "waiting",
      tenant_id: s.tenant_id,
      tenant: s.tenant,
      on: s.on,
      // For a card: what it paid last time.
      amount:
        s.amount ??
        cards.find((o) => o.subscriptionId === s.subscription_id && o.status in COLLECTED)
          ?.amount ??
        null,
      detail: [s.plan, `${s.seats} kişi`, via[s.provider]].filter(Boolean).join(" · "),
      label: s.late ? "Gecikti" : "Bekleniyor",
      tone: s.late ? "danger" : "neutral",
      due: true,
    }));
  const all = [...card, ...transfers];
  return [
    ...pending,
    ...due,
    ...all.filter((e) => e.kind === "late"),
    ...all.filter((e) => e.kind === "paid").sort((a, b) => b.on.localeCompare(a.on)),
  ];
}
