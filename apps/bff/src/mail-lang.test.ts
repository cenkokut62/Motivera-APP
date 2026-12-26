import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailer } from "./mail";

const sent = vi.fn<typeof fetch>(async () => new Response("{}"));
const last = () =>
  JSON.parse(sent.mock.lastCall![1]!.body as string) as { subject: string; text: string };

describe("mailer language", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("writes in the address owner's language, and in Turkish when that is unknown", async () => {
    vi.stubGlobal("fetch", sent);
    const vars = { actionUrl: "https://panel.motivera.app/x" };
    const saved = async () => ({
      subject: "HQ metni",
      html: "{{actionUrl}}",
      text: "{{actionUrl}}",
    });

    await createMailer("k", saved, async () => "de")!("a@example.com", "auth_recovery", vars);
    expect(last().subject).toBe("Motivera-Passwort zurücksetzen");
    expect(last().text).toContain(vars.actionUrl);

    const broken = async () => {
      throw new Error("down");
    };
    await createMailer("k", saved, broken)!("a@example.com", "auth_recovery", vars);
    expect(last().subject).toBe("HQ metni");
  });
});
