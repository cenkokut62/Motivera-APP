import { EMAIL_TEMPLATES, type EmailTemplateKey, emailProblems } from "@motivera/shared";
import { describe, expect, it } from "vitest";
import { MAIL_TEXTS, TURKISH_ONLY, translatedContent, translatedValue } from "./mail-texts";

const keys = (Object.keys(EMAIL_TEMPLATES) as EmailTemplateKey[]).filter(
  (k) => !TURKISH_ONLY.has(k),
);

describe("mail in the reader's language", () => {
  it("has every sentence of every mail that leaves the team", () => {
    const missing = new Set<string>();
    for (const key of keys) {
      const { subject, html, text } = EMAIL_TEMPLATES[key];
      const parts = [
        subject,
        ...text.split("\n"),
        ...[...html.matchAll(/>([^<>]+)</g)].map((m) => m[1]!),
      ];
      for (const part of parts.map((p) => p.trim()))
        if (part && !/^(\{\{\w+\}\}|[\W\d_]+|Motivera)$/.test(part) && !(part in MAIL_TEXTS))
          missing.add(part);
    }
    expect([...missing]).toEqual([]);
  });

  it.each(["en", "de", "fr", "es"])("%s keeps every placeholder", (lang) => {
    for (const key of keys) expect(emailProblems(key, translatedContent(key, lang)!)).toEqual([]);
  });

  it("stays Turkish for the team and for no choice", () => {
    expect(translatedContent("security_alert", "de")).toBeNull();
    expect(translatedContent("auth_recovery", null)).toBeNull();
    expect(translatedContent("auth_recovery", "de")!.subject).toBe(
      "Motivera-Passwort zurücksetzen",
    );
  });

  it("rewrites a date in words", () => {
    expect(translatedValue("endDate", "24 Ocak 2027", "de")).toBe("24. Januar 2027");
    expect(translatedValue("flowName", "Avans talebi", "de")).toBe("Avans talebi");
    expect(translatedValue("companyName", "Talep", "de")).toBe("Talep");
  });
});
