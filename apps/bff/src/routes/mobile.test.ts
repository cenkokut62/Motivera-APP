import { describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { type MobileVersions, compareVersions, easWebhookRoutes, mobileRoutes } from "./mobile";

const versions: MobileVersions = {
  minVersion: "1.2.0",
  latestVersion: "1.4.1",
  storeUrl: "https://apps.apple.com/tr/app/motivera/id0000000000",
};

function setup(t = { now: 0 }) {
  const backend = {
    versions: vi.fn(async () => versions),
    recordRelease: vi.fn(async () => true),
    countRequests: vi.fn(async () => undefined),
  };
  const app = mobileRoutes(backend, () => t.now, "release-secret");
  const get = (q: string) => app.request(`/config?${q}`);
  return { backend, app, get, t };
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
      ...setup().backend,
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

const GROUP = "5a1f0c7e-2b7d-4c55-9a51-0d6f0b8f1a11";

describe("what the config request reports", () => {
  it("adds the note only when there is one", async () => {
    const { get, backend } = setup();
    backend.versions.mockResolvedValue({ ...versions, note: "Daha hızlı açılış" });
    expect(await (await get("platform=ios&version=1.4.0")).json()).toEqual({
      platform: "ios",
      ...versions,
      update: "available",
      note: "Daha hızlı açılış",
    });
    backend.versions.mockResolvedValue({ ...versions, note: null });
    expect(await (await get("platform=android&version=1.4.0")).json()).not.toHaveProperty("note");
  });

  it("writes totals once a minute, without anything about the person", async () => {
    const { get, backend, t } = setup();
    await get("platform=ios&version=1.4.0");
    await get("platform=ios&version=1.4.0");
    await get(`platform=ios&version=1.4.0&runtime=abc123&update=${GROUP}`);
    await get("platform=ios&version=1.4.0&update=%3Cscript%3E");
    expect(backend.countRequests).not.toHaveBeenCalled();
    t.now = 61_000;
    await get("platform=ios&version=1.4.0&update=embedded");
    const row = { day: "1970-01-01", platform: "ios", version: "1.4.0" };
    expect(backend.countRequests).toHaveBeenCalledExactlyOnceWith([
      { ...row, update: "", n: 2 },
      { ...row, update: GROUP, n: 1 },
      { ...row, update: "unknown", n: 1 },
      { ...row, update: "embedded", n: 1 },
    ]);
  });

  it("keeps the totals when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { get, backend, t } = setup();
    backend.countRequests.mockRejectedValueOnce(new Error("down"));
    await get("platform=ios&version=1.4.0");
    t.now = 61_000;
    expect((await get("platform=ios&version=1.4.0")).status).toBe(200);
    t.now = 122_000;
    await get("platform=ios&version=1.4.0");
    expect(backend.countRequests).toHaveBeenLastCalledWith([expect.objectContaining({ n: 3 })]);
  });

  it("limits one address", async () => {
    const { get } = setup();
    for (let i = 0; i < 300; i++) await get("platform=ios&version=1.4.0");
    expect((await get("platform=ios&version=1.4.0")).status).toBe(429);
  });
});

describe("POST /v1/mobile/releases", () => {
  const body = {
    updateGroupId: GROUP,
    platform: "ios",
    runtimeVersion: "abc123",
    channel: "production",
  };
  const post = (app: ReturnType<typeof setup>["app"], data: object, secret = "release-secret") =>
    app.request("/releases", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify(data),
    });

  it("records an update", async () => {
    const { app, backend } = setup();
    const res = await post(app, { ...body, message: "Düzeltmeler", commit: "fa0ef3d" });
    expect(await res.json()).toEqual({ ok: true, duplicate: false });
    expect(backend.recordRelease).toHaveBeenCalledWith({
      kind: "update",
      platform: "ios",
      status: "finished",
      external_id: GROUP,
      runtime_version: "abc123",
      channel: "production",
      message: "Düzeltmeler",
      commit: "fa0ef3d",
    });
  });

  it("refuses a wrong secret and bad values", async () => {
    const { app, backend } = setup();
    expect((await post(app, body, "other")).status).toBe(401);
    expect((await post(app, { ...body, updateGroupId: "x" })).status).toBe(400);
    expect((await post(app, { ...body, platform: "all" })).status).toBe(400);
    expect(backend.recordRelease).not.toHaveBeenCalled();
    const off = mobileRoutes(backend);
    expect((await off.request("/releases", { method: "POST" })).status).toBe(503);
  });
});

describe("POST /v1/webhooks/eas", () => {
  const SECRET = "a-secret-of-sixteen";
  const sign = (body: string) => `sha1=${createHmac("sha1", SECRET).update(body).digest("hex")}`;
  const send = (data: unknown, signature?: string) => {
    const { backend } = setup();
    const body = typeof data === "string" ? data : JSON.stringify(data);
    const res = easWebhookRoutes(SECRET, backend).request("/", {
      method: "POST",
      headers: { "expo-signature": signature ?? sign(body) },
      body,
    });
    return { backend, res };
  };
  const build = {
    id: GROUP,
    platform: "ios",
    status: "finished",
    completedAt: "2026-12-25T09:00:00.000Z",
    artifacts: { buildUrl: "https://expo.dev/artifacts/eas/a.ipa" },
    metadata: {
      appVersion: "1.4.1",
      appBuildVersion: "42",
      runtimeVersion: "abc123",
      channel: "production",
      buildProfile: "production",
      distribution: "store",
      gitCommitHash: "fa0ef3d",
      gitCommitMessage: "feat: ölçü",
    },
  };

  it("refuses a wrong or missing signature", async () => {
    for (const s of ["sha1=00", "", sign("other")]) {
      const { backend, res } = send(build, s);
      expect((await res).status).toBe(401);
      expect(backend.recordRelease).not.toHaveBeenCalled();
    }
  });

  it("records a build", async () => {
    const { backend, res } = send(build);
    expect((await res).status).toBe(200);
    expect(backend.recordRelease).toHaveBeenCalledWith({
      kind: "build",
      platform: "ios",
      status: "finished",
      external_id: GROUP,
      created_at: "2026-12-25T09:00:00.000Z",
      version: "1.4.1",
      build_number: "42",
      runtime_version: "abc123",
      channel: "production",
      profile: "production",
      distribution: "store",
      commit: "fa0ef3d",
      message: "feat: ölçü",
      archive_url: "https://expo.dev/artifacts/eas/a.ipa",
    });
  });

  it("records a failed submission with its reason", async () => {
    const { backend, res } = send({
      id: "s1",
      platform: "android",
      status: "errored",
      archiveUrl: "https://expo.dev/artifacts/eas/a.aab",
      turtleBuildId: GROUP,
      submissionInfo: { error: { message: "Version code already used" } },
    });
    expect((await res).status).toBe(200);
    expect(backend.recordRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "submit",
        status: "errored",
        message: "Version code already used",
        build_external_id: GROUP,
      }),
    );
  });

  it("answers a repeated delivery and an unreadable body with 200", async () => {
    const { backend } = setup();
    backend.recordRelease.mockResolvedValue(false);
    const body = JSON.stringify(build);
    const res = await easWebhookRoutes(SECRET, backend).request("/", {
      method: "POST",
      headers: { "expo-signature": sign(body) },
      body,
    });
    expect(await res.json()).toEqual({ ok: true, duplicate: true });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await send("{").res).status).toBe(200);
  });

  it("answers 500 when the database fails, so EAS tries again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { backend } = setup();
    backend.recordRelease.mockRejectedValue(new Error("down"));
    const body = JSON.stringify(build);
    const res = await easWebhookRoutes(SECRET, backend).request("/", {
      method: "POST",
      headers: { "expo-signature": sign(body) },
      body,
    });
    expect(res.status).toBe(500);
  });
});
