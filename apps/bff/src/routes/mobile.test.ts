import { describe, expect, it, vi } from "vitest";
import { compareVersions, mobileRoutes } from "./mobile";

const versions = {
  minVersion: "1.2.0",
  latestVersion: "1.4.1",
  storeUrl: "https://apps.apple.com/tr/app/motivera/id0000000000",
};

function setup(t = { now: 0 }) {
  const backend = { versions: vi.fn(async () => versions) };
  const app = mobileRoutes(backend, () => t.now);
  const get = (q: string) => app.request(`/config?${q}`);
  return { backend, get, t };
}

describe("GET /v1/mobile/config (PR 2.4f)", () => {
  it.each([
    ["1.1.9", "required"],
    ["1.2.0", "available"],
    ["1.4.0", "available"],
    ["1.4.1", "none"],
    ["2.0.0", "none"],
  ])("version %s is %s", async (version, update) => {
    const res = await setup().get(`platform=ios&version=${version}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ platform: "ios", ...versions, update });
  });

  it("compares numbers, not text", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
  });

  it("rejects a bad platform or version", async () => {
    const { get } = setup();
    expect((await get("platform=web&version=1.0.0")).status).toBe(400);
    expect((await get("platform=ios&version=1.0")).status).toBe(400);
  });

  it("caches a platform for a minute", async () => {
    const { get, backend, t } = setup();
    await get("platform=ios&version=1.0.0");
    t.now = 59_000;
    await get("platform=ios&version=1.0.0");
    expect(backend.versions).toHaveBeenCalledOnce();
    t.now = 61_000;
    await get("platform=ios&version=1.0.0");
    expect(backend.versions).toHaveBeenCalledTimes(2);
  });

  it("answers 503 when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const app = mobileRoutes({
      versions: vi.fn(async () => {
        throw new Error("relation does not exist");
      }),
    });
    expect((await app.request("/config?platform=ios&version=1.0.0")).status).toBe(503);
  });

  it("answers 503 without a backend", async () => {
    expect((await mobileRoutes(null).request("/config?platform=ios&version=1.0.0")).status).toBe(
      503,
    );
  });
});
