import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EMAIL_GROUPS,
  EMAIL_TEMPLATES,
  type EmailTemplateKey,
  emailExamples,
  emailProblems,
  fillEmail,
  renderEmail,
} from "./email-templates";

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

  const keys = Object.keys(EMAIL_TEMPLATES) as EmailTemplateKey[];

  it("every default text passes its own check and stands in one group", () => {
    for (const key of keys) expect(emailProblems(key, EMAIL_TEMPLATES[key]), key).toEqual([]);
    expect(EMAIL_GROUPS.flatMap((g) => g.keys).sort()).toEqual([...keys].sort());
  });

  it("refuses unknown fields, broken braces, a lost link and a two-line subject", () => {
    const { subject, html, text } = EMAIL_TEMPLATES.auth_recovery;
    const problems = (c: Partial<typeof EMAIL_TEMPLATES.auth_recovery>) =>
      emailProblems("auth_recovery", { subject, html, text, ...c } as never);
    expect(problems({ html: `${html}{{ .TokenHash }}` as never })).toHaveLength(1);
    expect(problems({ html: `${html}{{şifre}}` as never })).toHaveLength(1);
    expect(problems({ html: `${html}{{constructor}}` as never })).toHaveLength(1);
    expect(problems({ text: `${text} {{actionUrl` as never })).toHaveLength(1);
    expect(problems({ html: "<p>Merhaba</p>" as never })).toHaveLength(1);
    expect(problems({ text: "Merhaba" as never })).toHaveLength(1);
    expect(problems({ subject: "a\nb" as never })).toHaveLength(1);
    expect(problems({ subject: " " as never })).toHaveLength(1);
    expect(problems({ html: "x".repeat(100_001) as never })).toHaveLength(2);
  });

  it("renders a text HQ wrote, and never a broken one", () => {
    const vars = { loginUrl: "https://hq.motivera.app/giris" };
    const own = {
      subject: "Merhaba",
      html: '<a href="{{ loginUrl }}">Gir</a>',
      text: "{{loginUrl}}",
    };
    expect(renderEmail("hq_staff_added", vars, own).html).toBe(
      '<a href="https://hq.motivera.app/giris">Gir</a>',
    );
    expect(() => renderEmail("hq_staff_added", vars, { ...own, text: "yok" })).toThrow();
    expect(() => renderEmail("hq_staff_added", {} as never)).toThrow("missing value");
    expect(
      fillEmail({ ...own, text: "{{bilinmeyen}}" }, emailExamples("hq_staff_added")).text,
    ).toBe("{{bilinmeyen}}");
  });

  // Supabase sends these files itself while the Send Email hook is off.
  it("the auth mails read the same with and without the hook", () => {
    const files = {
      auth_confirmation: [
        "confirmation",
        "{{ .RedirectTo }}/dogrula?token_hash={{ .TokenHash }}&amp;type=email",
      ],
      auth_invite: [
        "invite",
        "{{ .RedirectTo }}/davet?token_hash={{ .TokenHash }}&amp;type=invite",
      ],
      auth_recovery: [
        "recovery",
        "{{ .RedirectTo }}/sifre-yenile?token_hash={{ .TokenHash }}&amp;type=recovery",
      ],
      auth_email_change: ["email_change", "{{ .ConfirmationURL }}"],
      auth_password_changed: ["password_changed_notification", "no link"],
    } as const;
    const config = readFileSync(new URL("../../../supabase/config.jsonc", import.meta.url), "utf8");
    for (const [key, [file, link]] of Object.entries(files)) {
      const t = EMAIL_TEMPLATES[key as keyof typeof files];
      const html = readFileSync(
        new URL(`../../../supabase/templates/${file}.html`, import.meta.url),
        "utf8",
      );
      expect(t.html, key).toBe(
        html
          .replace(link, "{{actionUrl}}")
          .replace("{{ .NewEmail }}", "{{newEmail}}")
          .replace("{{ .Email }}", "{{email}}"),
      );
      expect(config, key).toContain(`"subject": "${t.subject}"`);
    }
  });
});
