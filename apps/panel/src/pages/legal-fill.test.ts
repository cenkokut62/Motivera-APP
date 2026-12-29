import { describe, expect, it } from "vitest";
import {
  fillPlaceholders,
  optional,
  placeholders,
  removePlaceholders,
  toBlocks,
} from "./legal-fill";

describe("legal-fill", () => {
  it("lists each placeholder once", () => {
    expect(placeholders("a [X] b [Y] c [X]")).toEqual(["X", "Y"]);
  });
  it("fills only non-empty values", () => {
    expect(fillPlaceholders("a [X] b [Y]", { X: " bir ", Y: " " })).toBe("a bir b [Y]");
  });
  it("splits title, headings and paragraphs", () => {
    const b = toBlocks("BAŞLIK\n\nGiriş metni.\n\n1. Veri sorumlusu\nFirma\nAdres");
    expect(b.map((x) => x.kind)).toEqual(["title", "text", "heading", "text"]);
    expect(b[3]?.text).toBe("Firma\nAdres");
  });
});

describe("optional blanks", () => {
  it("removes only what HR says there is none of", () => {
    const text = "A [Başka alıcılar varsa burada belirtin.] B [Şirket adresi]";
    expect(placeholders(text).filter(optional)).toEqual(["Başka alıcılar varsa burada belirtin."]);
    expect(removePlaceholders(text, placeholders(text).filter(optional))).toBe(
      "A B [Şirket adresi]",
    );
  });
});
