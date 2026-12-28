import { describe, expect, it } from "vitest";
import { cardCollected, type HqPayments, ledgerEntries, type LedgerCardOrder } from "./hq-ledger";

const firm = { tenant_id: "t1", tenant: "Ege Tekstil A.Ş." };
const data: HqPayments = {
  month_transfer: 1000,
  uninvoiced: 1,
  refunds: null,
  pending: [{ ...firm, id: "n2", code: "MTR-2", plan: "A", amount: 5, paid_on: "2026-12-27" }],
  transfers: [
    {
      ...firm,
      id: "p1",
      notice_id: "n1",
      amount: 1000,
      paid_on: "2026-12-10",
      plan: "A",
      seats: 3,
      code: "MTR-1",
      invoiced: false,
    },
  ],
  due: [
    {
      ...firm,
      provider: "polar",
      subscription_id: "s1",
      plan: "A",
      seats: 3,
      on: "2026-12-01",
      late: true,
      amount: null,
    },
  ],
  cards: [{ ...firm, subscription_id: "s1" }],
};
const order = (id: string, status: string, day = "20", refunded = 0): LedgerCardOrder => ({
  id,
  subscriptionId: "s1",
  at: `2026-12-${day}T10:00:00Z`,
  status,
  amount: 100,
  refunded,
  invoice: null,
});

describe("ledgerEntries", () => {
  it("keeps an uninvoiced transfer paid and sorts paid lines together", () => {
    const list = ledgerEntries(data, [
      order("c1", "paid"),
      order("c2", "partially_refunded", "05"),
    ]);
    expect(list.map((e) => e.key)).toEqual(["n2", "due-t1", "c1", "p1", "c2"]);
    expect(list[3]).toMatchObject({ kind: "paid", uninvoiced: true, noticeId: "n1" });
    expect(list[4]!.label).toBe("Kısmen iade edildi");
    expect(list[1]!.amount).toBe(100);
  });

  it("counts a failed charge once and leaves a void order out", () => {
    const list = ledgerEntries(data, [order("c1", "pending"), order("c2", "void")]);
    expect(list.filter((e) => e.kind === "late").map((e) => e.key)).toEqual(["c1"]);
    expect(list.some((e) => e.key === "c2")).toBe(false);
  });

  it("sums only collected card money of the month, less refunds", () => {
    const orders = [order("a", "paid"), order("b", "refunded", "21", 100), order("c", "void")];
    expect(cardCollected(orders, "2026-12")).toBe(100);
    expect(cardCollected(orders, "2026-11")).toBe(0);
  });
});
