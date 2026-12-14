import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATES, renderEmail } from "./email-templates";

describe("email templates", () => {
  it("fills placeholders and escapes html", () => {
    const out = renderEmail("login_locked", {
      lockedUntil: "14.12.2026 15:30",
      resetUrl: "https://panel.motivera.app/a/sifremi-unuttum?x=1&y=<2>",
    });
    expect(out.html).toContain("14.12.2026 15:30");
    expect(out.html).toContain("x=1&#38;y=&#60;2&#62;");
    expect(out.text).toContain("x=1&y=<2>");
    expect(out.html).not.toMatch(/\{\{/);
  });

  it("every placeholder used in a template is declared, and every declared one is used", () => {
    for (const [key, t] of Object.entries(EMAIL_TEMPLATES)) {
      const used = new Set(
        [...`${t.subject}${t.html}${t.text}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]),
      );
      expect([...used].sort(), key).toEqual(Object.keys(t.placeholders).sort());
    }
  });
});
