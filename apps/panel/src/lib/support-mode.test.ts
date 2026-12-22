import { beforeAll, describe, expect, it, vi } from "vitest";

const good = {
  token: "a.b.c",
  sessionId: "58000000-0000-4000-8000-000000000001",
  slug: "aydin-lojistik",
  endsAt: new Date(Date.now() + 60_000).toISOString(),
};

describe("support mode", () => {
  let m: typeof import("./support-mode");
  beforeAll(async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, removeItem: () => {} });
    m = await import("./support-mode");
  });

  it("takes only a complete, unexpired hand-over", () => {
    expect(m.parseSupportMode({ ...good, type: "support-session" })).toEqual(good);
    expect(m.parseSupportMode(null)).toBeNull();
    expect(m.parseSupportMode({ ...good, token: "x" })).toBeNull();
    expect(m.parseSupportMode({ ...good, slug: "//evil.example" })).toBeNull();
    expect(m.parseSupportMode({ ...good, endsAt: "2020-01-01T00:00:00Z" })).toBeNull();
    expect(m.parseSupportMode({ ...good, endsAt: "yarın" })).toBeNull();
  });

  it("names a page without anything personal", () => {
    expect(m.pageOf("/firma")).toEqual({ page: "genel-bakis", record: null });
    expect(m.pageOf(`/firma/personel/${good.sessionId}`)).toEqual({
      page: "personel",
      record: good.sessionId,
    });
    expect(m.pageOf("/firma/personel/yeni").record).toBeNull();
  });
});
