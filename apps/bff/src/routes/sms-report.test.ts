import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { AccountsBackend } from "./accounts";

function setup(token: string | undefined = "t0ken") {
  const recordSmsDelivery = vi.fn(async () => undefined);
  const app = createApp({
    signup: null,
    auth: null,
    accounts: { recordSmsDelivery } as unknown as AccountsBackend,
    smsReportToken: token,
    sendMail: null,
    sendSms: null,
    allowedOrigins: [],
    panelUrl: "https://panel.motivera.app",
  });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { post, recordSmsDelivery };
}

const report = {
  report: {
    id: 1599558518,
    packet_id: 104525848,
    status: "undelivered",
    to: "+905321234567",
    body: "x",
  },
};

describe("İleti Merkezi delivery webhook", () => {
  it("records the status of the order named by packet_id", async () => {
    const { post, recordSmsDelivery } = setup();
    const res = await post("/v1/hooks/iletimerkezi/t0ken", report);
    expect(res.status).toBe(200);
    expect(recordSmsDelivery).toHaveBeenCalledWith("104525848", "undelivered");
  });

  it("refuses a wrong token and a body without an order", async () => {
    const { post, recordSmsDelivery } = setup();
    expect((await post("/v1/hooks/iletimerkezi/wrong", report)).status).toBe(403);
    expect((await post("/v1/hooks/iletimerkezi/t0ken", { report: {} })).status).toBe(400);
    expect(recordSmsDelivery).not.toHaveBeenCalled();
  });

  it("answers 503 until a token is set", async () => {
    const { post } = setup("");
    expect((await post("/v1/hooks/iletimerkezi/anything", report)).status).toBe(503);
  });
});
