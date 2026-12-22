import { describe, expect, it } from "vitest";
import { fillPlaceholders, placeholders, toBlocks } from "./legal-fill";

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
