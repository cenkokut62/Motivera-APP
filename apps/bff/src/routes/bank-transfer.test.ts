import { describe, expect, it, vi } from "vitest";
import { type BankTransferBackend, bankTransferRoutes } from "./bank-transfer";

const ID = "11111111-1111-4111-8111-111111111111";
const NOTICE = {
  id: ID,
  tenant: "Kaya Tekstil",
  slug: "kaya",
  code: "MTR-2026-0042",
  amount: 1_250_000,
  email: "owner@example.invalid",
  invoice_email: "muhasebe@example.invalid",
  invoice_no: "MTV2026000000001",
  invoice_path: `${ID}/invoice/${ID}.pdf`,
  until: "2027-01-23",
};

function setup(rpc: BankTransferBackend["rpc"], file: string | null = "cGRm") {
  const backend: BankTransferBackend = {
    rpc: vi.fn(rpc),
    hqEmails: async () => ["ekip@example.invalid"],
    email: async () => "ece@example.invalid",
    file: async () => file,
  };
  const send = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
  const app = bankTransferRoutes(backend, send as never, "https://panel", "https://hq");
  const post = (path: string, body: unknown, auth = "Bearer t") =>
    app.request(path, {
      method: "POST",
      headers: { authorization: auth, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { backend, send, post };
}

const report = {
  orderId: ID,
  amount: 1_250_000,
  sender: "Kaya Tekstil",
  sendingBank: "Test Bankası",
  paidOn: "2026-12-28",
  paidTime: null,
  receiptPath: `${ID}/receipt/${ID}.pdf`,
  codeWritten: true,
  note: "",
};

describe("bank transfer", () => {
  it("mails the owner and the team about a report", async () => {
    const { post, send } = setup(async () => ({ data: NOTICE }));
    const res = await post("/tenants/kaya/billing/transfer-notice", report);
    expect(res.status).toBe(201);
    expect(send.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["owner@example.invalid", "transfer_received"],
      ["ekip@example.invalid", "transfer_new_hq"],
    ]);
    expect(send.mock.calls[0]![2]).toMatchObject({ amount: "12.500,00 TL" });
  });

  it("passes on what the database refuses, without mail", async () => {
    const { post, send } = setup(async () => ({ code: "55000", message: "waiting" }));
    const res = await post("/tenants/kaya/billing/transfer-notice", report);
    expect([res.status, await res.json()]).toEqual([409, { error: "waiting" }]);
    expect(send).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const { post, backend } = setup(async () => ({ data: NOTICE }));
    expect((await post(`/hq/transfers/${ID}/approve`, { from: "2026-12-28" }, "")).status).toBe(
      403,
    );
    expect(backend.rpc).not.toHaveBeenCalled();
  });

  it("attaches the invoice and marks it sent only when it left", async () => {
    const ok = setup(async () => ({ data: NOTICE }));
    const body = { number: "MTV2026000000001", path: NOTICE.invoice_path };
    expect(await (await ok.post(`/hq/transfers/${ID}/invoice`, body)).json()).toEqual({
      mailed: true,
    });
    expect(ok.send.mock.calls[0]![3]).toMatchObject({ attachments: [{ content: "cGRm" }] });
    expect(ok.backend.rpc).toHaveBeenLastCalledWith("t", "hq_transfer_invoice_sent", {
      p_notice_id: ID,
    });

    const lost = setup(async () => ({ data: NOTICE }), null);
    expect(await (await lost.post(`/hq/transfers/${ID}/invoice`, body)).json()).toEqual({
      mailed: false,
    });
    expect(lost.backend.rpc).toHaveBeenCalledTimes(1);
  });

  it("mails the team once a second person approves an IBAN", async () => {
    const { post, send } = setup(async () => ({
      data: { bank_name: "Test Bankası", iban_end: "1326", requested_by: "Ece Yılmaz" },
    }));
    expect((await post(`/hq/bank-accounts/changes/${ID}/approve`, {})).status).toBe(200);
    expect(send.mock.calls[0]![1]).toBe("bank_account_changed");
  });

  it("asks for approval only when the IBAN changed", async () => {
    const account = {
      id: ID,
      iban: "TR330006100519786457841326",
      bankName: "Test Bankası",
      branch: "",
      holder: "Motivera",
      active: true,
    };
    const same = setup(async () => ({ data: false }));
    await same.post("/hq/bank-accounts", account);
    expect(same.send).not.toHaveBeenCalled();
    const changed = setup(async () => ({ data: true }));
    await changed.post("/hq/bank-accounts", account);
    expect(changed.send.mock.calls[0]![1]).toBe("bank_account_pending");
    expect(changed.send.mock.calls[0]![2]).toMatchObject({
      ibanEnd: "1326",
      changedBy: "ece@example.invalid",
    });
  });

  it("mails the owner once a refund is marked sent", async () => {
    const { post, send } = setup(async () => ({
      data: { ...NOTICE, sent_on: "2026-12-28" },
    }));
    const res = await post(`/hq/refunds/${ID}/sent`, { sentOn: "2026-12-28" });
    expect(await res.json()).toEqual({ mailed: true });
    expect(send).toHaveBeenCalledWith(
      "owner@example.invalid",
      "refund_sent",
      expect.objectContaining({ amount: "12.500,00 TL", sentDate: "28 Aralık 2026" }),
      { idempotencyKey: `refund-sent-${ID}` },
    );
    expect((await post(`/hq/refunds/${ID}/sent`, { sentOn: "dün" })).status).toBe(400);
  });
});
