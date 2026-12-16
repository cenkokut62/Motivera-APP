import { describe, expect, it, vi } from "vitest";
import { createSmsSender, iletiMerkeziSender } from "./sms";

const reply = (status: number, code: string | number) =>
  new Response(JSON.stringify({ response: { status: { code, message: "x" } } }), { status });

describe("İleti Merkezi sender", () => {
  it("posts a transactional order without İYS and the + of the number", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, "200"));
    await iletiMerkeziSender("k", "h", "MOTIVERA", fetchMock)("+905321234567", "Kod: 123456");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.iletimerkezi.com/v1/send-sms/json");
    expect(JSON.parse(init.body)).toEqual({
      request: {
        authentication: { key: "k", hash: "h" },
        order: {
          sender: "MOTIVERA",
          iys: "0",
          message: { text: "Kod: 123456", receipents: { number: ["905321234567"] } },
        },
      },
    });
  });

  it("returns the order id that delivery reports name", async () => {
    const res = new Response(
      JSON.stringify({ response: { status: { code: "200" }, order: { id: "12323232" } } }),
    );
    const send = iletiMerkeziSender("k", "h", "S", vi.fn().mockResolvedValue(res));
    await expect(send("+905321234567", "x")).resolves.toBe("12323232");
  });

  it("accepts a numeric success code", async () => {
    const send = iletiMerkeziSender("k", "h", "S", vi.fn().mockResolvedValue(reply(200, 200)));
    await expect(send("+905321234567", "x")).resolves.toBeUndefined();
  });

  it("throws the provider code without the number or the text", async () => {
    const send = iletiMerkeziSender("k", "h", "S", vi.fn().mockResolvedValue(reply(402, "402")));
    await expect(send("+905321234567", "gizli")).rejects.toThrow(/^iletimerkezi 402$/);
  });

  it("is off without credentials and refuses an unknown provider", () => {
    expect(createSmsSender({ SMS_PROVIDER: "none" })).toBeNull();
    expect(createSmsSender({ SMS_PROVIDER: "iletimerkezi", ILETIMERKEZI_API_KEY: "k" })).toBeNull();
    expect(() => createSmsSender({ SMS_PROVIDER: "x" })).toThrow();
  });
});
