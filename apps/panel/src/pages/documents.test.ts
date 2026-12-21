import { describe, expect, it } from "vitest";
import { DOC_MAX_BYTES, daysLeft, docPath, fileProblem } from "./documents";

describe("documents", () => {
  it("accepts PDF and images within 10 MB only", () => {
    expect(fileProblem({ type: "application/pdf", size: 1000 })).toBeNull();
    expect(fileProblem({ type: "image/png", size: DOC_MAX_BYTES })).toBeNull();
    expect(fileProblem({ type: "image/png", size: DOC_MAX_BYTES + 1 })).toMatch(/10 MB/);
    expect(fileProblem({ type: "text/html", size: 10 })).toMatch(/PDF/);
    expect(fileProblem({ type: "application/pdf", size: 0 })).toMatch(/boş/);
  });
  it("builds the path the database policy accepts", () => {
    const t = "00000000-0000-4000-a000-000000000001";
    const e = "00000000-0000-4000-a000-000000000002";
    expect(docPath(t, e, "image/jpeg")).toMatch(new RegExp(`^${t}/${e}/[0-9a-f-]{36}\\.jpg$`));
  });
  it("counts days to expiry", () => {
    const today = new Date(2026, 11, 22);
    expect(daysLeft("2026-12-25", today)).toBe(3);
    expect(daysLeft("2026-12-20", today)).toBe(-2);
    expect(daysLeft(null, today)).toBeNull();
  });
});
