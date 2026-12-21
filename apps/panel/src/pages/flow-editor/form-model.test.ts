import { describe, expect, it } from "vitest";
import { slug, uniqueKey } from "./form-model";

describe("form field codes", () => {
  it("makes a database-valid code from a Turkish label", () => {
    expect(slug("Tutar (TL)")).toBe("tutar_tl");
    expect(slug("Çıkış Şehri")).toBe("cikis_sehri");
    expect(slug("İzin başlangıcı")).toBe("izin_baslangici");
    expect(slug("2. gün")).toBe("gun");
    expect(slug("")).toBe("");
    expect(slug("a".repeat(50))).toHaveLength(32);
  });
  it("keeps codes unique", () => {
    expect(uniqueKey("tutar", [])).toBe("tutar");
    expect(uniqueKey("tutar", ["tutar", "tutar_2"])).toBe("tutar_3");
    expect(uniqueKey("", [])).toBe("alan");
  });
});
