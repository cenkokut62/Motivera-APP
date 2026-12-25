import { describe, expect, it, vi } from "vitest";
import { fill, formatValue, renderDocument } from "./document";
import {
  type HookBackend,
  type HookRow,
  isPublicAddress,
  postWebhook,
  publicLookup,
  runHooks,
  signWebhook,
} from "./hooks";
import { verifyWebhook } from "./webhook-signature";

const backend = (rows: HookRow[], wanted = true): HookBackend => ({
  claimHooks: vi.fn(async () => rows),
  finishHook: vi.fn(async () => wanted),
  uploadDocument: vi.fn(async () => undefined),
  removeDocument: vi.fn(async () => undefined),
});
const secret = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;

describe("addresses a webhook may reach", () => {
  it("allows public ones only", () => {
    for (const ip of ["93.184.216.34", "2606:4700:4700::1111"])
      expect(isPublicAddress(ip), ip).toBe(true);
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.31.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.100.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
      "not-an-address",
    ])
      expect(isPublicAddress(ip), ip).toBe(false);
  });

  it("refuses a name that resolves to this machine, and a literal address", async () => {
    const error = await new Promise((done) =>
      publicLookup("localhost", { all: true }, (e) => done(e)),
    );
    expect((error as Error).message).toBe("blocked_address");
    for (const url of [
      "https://127.0.0.1/x",
      "https://[::1]/x",
      "https://93.184.216.34/x",
      "http://example.com/x",
      "https://example.com:8443/x",
    ])
      expect(await postWebhook(url, {}, "{}"), url).toEqual({
        error: "blocked_address",
        final: true,
      });
  });
});

describe("webhook signature", () => {
  it("passes the check we use for incoming ones", () => {
    const h = signWebhook(secret, "row-1", '{"a":1}');
    const headers = {
      id: h["webhook-id"],
      timestamp: h["webhook-timestamp"],
      signature: h["webhook-signature"],
    };
    expect(verifyWebhook(secret, headers, '{"a":1}')).toBe(true);
    expect(verifyWebhook(secret, headers, '{"a":2}')).toBe(false);
  });
});

describe("document", () => {
  it("fills placeholders once and formats them", () => {
    expect(
      fill("{ad_soyad} {ise_giris} {yok}", { ad_soyad: "{ise_giris}", ise_giris: "2026-03-01" }),
    ).toBe("{ise_giris} 01.03.2026 {yok}");
    expect(formatValue("form.tutar", 1500)).toBe("1.500");
    expect(formatValue("calisma_sekli", "hybrid")).toBe("Hibrit");
    expect(formatValue("form.x", null)).toBe("—");
  });

  it("makes a PDF with Turkish letters over several pages", async () => {
    const pdf = await renderDocument(
      "Çalışma Belgesi — {ad_soyad}",
      `${"Işık Şahin'in ücreti ₺ olarak ödenir. ".repeat(200)}\n${"ğ".repeat(400)}`,
      { ad_soyad: "İpek Güneş" },
    );
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(10_000);
  });
});

describe("the hook lane", () => {
  const webhook: HookRow = {
    id: "w1",
    channel: "webhook",
    data: { event: { flow: "İzin" } },
    url: "https://hooks.example.com",
    secret,
  };
  const document: HookRow = {
    id: "d1",
    channel: "document",
    data: { title: "Yazı", text: "Metin", values: {}, path: "t/e/d1.pdf" },
    url: null,
    secret: null,
  };

  it("signs and sends, and records a failure", async () => {
    const post = vi.fn(async () => ({ error: "http_500", final: false }));
    const b = backend([webhook]);
    expect(await runHooks(b, post)).toEqual({ sent: 0, failed: 1 });
    expect(post).toHaveBeenCalledWith(
      webhook.url,
      expect.objectContaining({ "webhook-id": "w1" }),
      '{"type":"flow.webhook","flow":"İzin"}',
    );
    expect(b.finishHook).toHaveBeenCalledWith("w1", "http_500", false);
  });

  it("gives up at once when the address is gone", async () => {
    const b = backend([{ ...webhook, url: null }]);
    await runHooks(b, vi.fn());
    expect(b.finishHook).toHaveBeenCalledWith("w1", "no_endpoint", true);
  });

  it("uploads the document, and removes it if the run has stopped", async () => {
    const ok = backend([document]);
    expect(await runHooks(ok)).toEqual({ sent: 1, failed: 0 });
    expect(ok.uploadDocument).toHaveBeenCalledWith("t/e/d1.pdf", expect.any(Uint8Array));
    expect(ok.removeDocument).not.toHaveBeenCalled();
    const stopped = backend([document], false);
    await runHooks(stopped);
    expect(stopped.removeDocument).toHaveBeenCalledWith("t/e/d1.pdf");
  });
});
