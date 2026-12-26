import { describe, expect, it } from "vitest";
import {
  accountDeletedSms,
  approvalSms,
  reminderSms,
  resetCodeSms,
  tempCodeSms,
} from "./sms-texts";

/** GSM 03.38 basic set. */
const GSM =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

describe("sms in the reader's language", () => {
  it.each(["en", "de", "fr", "es"])("%s stays in the 7-bit alphabet", (lang) => {
    const all = [
      resetCodeSms(lang, "Acme", "123456"),
      tempCodeSms(lang, "Acme", "123456"),
      accountDeletedSms(lang),
      approvalSms(lang, "Ada", "Leave", "https://x.example/a"),
      reminderSms(lang, "Leave", "https://x.example/a"),
    ].join(" ");
    expect([...all].filter((c) => !GSM.includes(c))).toEqual([]);
  });

  it("is Turkish when no language is known", () => {
    expect(accountDeletedSms(undefined)).toContain("silindi");
  });
});
