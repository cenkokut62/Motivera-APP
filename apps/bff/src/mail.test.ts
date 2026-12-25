import { EMAIL_TEMPLATES } from "@motivera/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LoadTemplate, createMailer } from "./mail";

const vars = { loginUrl: "https://hq.motivera.app/giris" };
const own = { subject: "Bizim konu", html: '<a href="{{loginUrl}}">Gir</a>', text: "{{loginUrl}}" };

afterEach(() => vi.restoreAllMocks());

async function send(
  load: LoadTemplate,
  options?: Parameters<NonNullable<ReturnType<typeof createMailer>>>[3],
) {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  await createMailer("key", load)!("a@example.com", "hq_staff_added", vars, options);
  const init = fetch.mock.calls[0]![1]!;
  return { body: JSON.parse(init.body as string), headers: init.headers as Record<string, string> };
}

describe("mailer", () => {
  it("uses the text HQ saved", async () => {
    const { body, headers } = await send(async () => own);
    expect(body).toMatchObject({ subject: "Bizim konu", text: vars.loginUrl });
    expect(headers).not.toHaveProperty("idempotency-key");
  });

  it("falls back to the default when there is none, it is broken, or the database fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const usual = EMAIL_TEMPLATES.hq_staff_added.subject;
    expect((await send(async () => null)).body.subject).toBe(usual);
    expect(error).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await send(async () => ({ ...own, text: "bağlantı yok" }))).body.subject).toBe(usual);
    vi.mocked(globalThis.fetch).mockRestore();
    expect((await send(async () => Promise.reject(new Error("down")))).body.subject).toBe(usual);
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it("carries the firm's logo inside the mail", async () => {
    const logo = { content: "aGk=", filename: "logo.png" };
    const { body } = await send(async () => own, { logo });
    expect(body.attachments).toEqual([{ ...logo, content_id: "firm-logo" }]);
    expect(body.html).toContain('src="cid:firm-logo"');
  });

  it("puts a finished page in place of the html part only", async () => {
    const { body } = await send(async () => own, { html: "<p>Tasarım</p>" });
    expect(body).toMatchObject({ html: "<p>Tasarım</p>", text: vars.loginUrl });
  });

  it("sends a draft without reading the saved text, and passes the idempotency key", async () => {
    const load = vi.fn(async () => null);
    const { body, headers } = await send(load, { content: own, idempotencyKey: "msg_1" });
    expect(body.subject).toBe("Bizim konu");
    expect(headers["idempotency-key"]).toBe("msg_1");
    expect(load).not.toHaveBeenCalled();
  });
});
