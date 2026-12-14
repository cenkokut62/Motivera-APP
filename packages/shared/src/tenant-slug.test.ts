import { describe, expect, it } from "vitest";
import { tenantSlugSchema } from "./tenant-slug";

describe("tenantSlugSchema", () => {
  it("accepts a normal slug", () => {
    expect(tenantSlugSchema.safeParse("x-holding").success).toBe(true);
  });
  it.each(["hq", "api", "destek", "giris", "kayit", "sifre"])("rejects reserved slug %s", (s) => {
    expect(tenantSlugSchema.safeParse(s).success).toBe(false);
  });
  it.each(["A-Holding", "-x", "x-", "x", "şirket"])("rejects malformed slug %s", (s) => {
    expect(tenantSlugSchema.safeParse(s).success).toBe(false);
  });
});
