import { describe, expect, it } from "vitest";
import { accountingRows } from "./accounting";

const line = {
  tenant: "Ege Tekstil A.Ş.",
  legal_name: null,
  tax_no: "1234567890",
  invoice_no: null,
};

describe("accounting rows", () => {
  const rows = accountingRows(
    {
      transfers: [{ ...line, on: "2026-03-05", amount: 500 }],
      refunds: [
        {
          ...line,
          on: "2026-03-20",
          tax_no: "10000000146",
          amount: 100,
          reason: "rejected",
          recorded: false,
        },
      ],
      cards: [{ subscription_id: "s1", tenant: "Ula Gıda" }],
    },
    {
      orders: [
        {
          id: "o1",
          // Already 1 March in Istanbul.
          at: "2026-02-28T22:30:00Z",
          subscriptionId: "s1",
          invoice: "M-1",
          billingName: "Ula Gıda San. Ltd.",
          taxId: null,
          currency: "try",
          net: 1000,
          tax: 200,
          total: 1200,
        },
      ],
      earlier: [],
      refunds: [
        {
          at: "2026-03-10T09:00:00Z",
          orderId: "o1",
          subscriptionId: "s1",
          currency: "try",
          amount: 100,
          tax: 20,
        },
      ],
    },
  );

  it("orders by Istanbul day and keeps refunds negative", () => {
    expect(rows.map((r) => [r.on, r.channel, r.kind, r.total])).toEqual([
      ["2026-03-01", "Kart", "Tahsilat", 1200],
      ["2026-03-05", "Havale", "Tahsilat", 500],
      ["2026-03-10", "Kart", "İade", -120],
      ["2026-03-20", "Havale", "İade", -100],
    ]);
  });

  it("names the firm and the invoice of a card refund, and leaves identity numbers out", () => {
    expect(rows[2]).toMatchObject({ tenant: "Ula Gıda", invoice: "M-1", currency: "TRY" });
    expect(rows[1]!.taxNo).toBe("1234567890");
    expect(rows[3]!.taxNo).toBe("");
    expect(rows[3]!.reason).toBe("Reddedilen bildirim (tahsilatı bu kayıtlarda yok)");
  });

  it("says so on money taken from the bank statement only", () => {
    const [row] = accountingRows(
      {
        transfers: [{ ...line, on: "2026-03-07", amount: 70, plan: "Profesyonel", surplus: true }],
        refunds: [],
        cards: [],
      },
      { orders: [], earlier: [], refunds: [] },
    );
    expect(row).toMatchObject({
      kind: "Tahsilat",
      total: 70,
      reason: "Kayda alınmayan giriş (banka ekstresinden)",
    });
  });
});
