import { describe, expect, it, vi } from "vitest";
import { breachedPassword } from "./breached";

// SHA-1("password") = 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
const answer = (body: string, ok = true) =>
  vi.fn(async () => new Response(body, { status: ok ? 200 : 503 })) as unknown as typeof fetch;

describe("breachedPassword", () => {
  it("finds a listed password and sends only the first five characters", async () => {
    const f = answer("1E4C9B93F3F0682250B6CF8331B7EE68FD8:42\r\nAAAA:1");
    expect(await breachedPassword("password", f)).toBe(true);
    expect(vi.mocked(f).mock.calls[0]![0]).toBe("https://api.pwnedpasswords.com/range/5baa6");
  });
  it("ignores padding rows and stays open when the service fails", async () => {
    expect(
      await breachedPassword("password", answer("1E4C9B93F3F0682250B6CF8331B7EE68FD8:0")),
    ).toBe(false);
    expect(await breachedPassword("password", answer("", false))).toBe(false);
  });
});
