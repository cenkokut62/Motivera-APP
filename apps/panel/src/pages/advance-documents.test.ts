import { describe, expect, it } from "vitest";
import { documentLine, fileProblem, toBase64, toBlob } from "./advance-documents-state";

describe("advance documents", () => {
  it("refuses other types, empty and large files", () => {
    expect(fileProblem({ type: "application/pdf", size: 10 })).toBeNull();
    expect(fileProblem({ type: "text/html", size: 10 })).toMatch("PDF");
    expect(fileProblem({ type: "image/png", size: 0 })).toBe("Dosya boş.");
    expect(fileProblem({ type: "image/png", size: 6 * 1024 * 1024 })).toMatch("5 MB");
  });

  it("never says why nothing was uploaded", () => {
    const base = { status: "waiting", own: false, can_upload: false } as const;
    expect(documentLine(base, "1 Oca")).toBe("Belge bekleniyor. Son gün 1 Oca.");
    expect(documentLine({ ...base, own: true }, "1 Oca")).toMatch("yetkiliye gösterin");
  });

  it("encodes a file larger than one chunk", async () => {
    const bytes = new Uint8Array(70_000).fill(65);
    expect(await toBase64(new Blob([bytes]))).toBe(Buffer.from(bytes).toString("base64"));
    expect(await toBlob(await toBase64(new Blob([bytes])), "image/png").size).toBe(70_000);
  });
});
