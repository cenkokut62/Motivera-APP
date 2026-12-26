import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  mobileLoginSchema,
  resendCodeSchema,
  setPasswordSchema,
  tempLoginSchema,
} from "./auth";
import { serverTexts } from "./server-errors";

describe("mobile sign-in messages", () => {
  it("are all in the translation list", () => {
    const list = serverTexts("de");
    const bad = [
      mobileLoginSchema.safeParse({ phone: "1", password: "", turnstileToken: "" }),
      resendCodeSchema.safeParse({ phone: "1", turnstileToken: "" }),
      tempLoginSchema.safeParse({ phone: "1", code: "1", turnstileToken: "" }),
      setPasswordSchema.safeParse({ ticket: "a".repeat(43), password: "" }),
      changePasswordSchema.safeParse({
        currentPassword: "",
        password: "a".repeat(73),
        confirm: "",
        turnstileToken: "",
      }),
    ];
    const said = bad.flatMap((r) => (r.success ? [] : r.error.issues.map((i) => i.message)));
    expect(said.length).toBeGreaterThan(8);
    expect(said.filter((m) => !(m in list))).toEqual([]);
  });
});
