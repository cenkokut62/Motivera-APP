import { describe, expect, it } from "vitest";
import {
  type MobilePlatform,
  type MobileRelease,
  canGoLive,
  requestPercent,
  shareBelow,
  requestTotals,
} from "./mobile-releases";

const release = (
  id: string,
  version: string | null,
  more: Partial<MobileRelease> = {},
): MobileRelease => ({
  id,
  kind: "build",
  version,
  build_number: null,
  channel: null,
  profile: null,
  distribution: "store",
  status: "finished",
  message: null,
  created_at: "2026-12-25T09:00:00Z",
  store_live_at: null,
  ...more,
});
const row = (version: string, n: number, update = "") => ({ version, n, update, update_at: null });

describe("canGoLive", () => {
  const live = (releases: MobileRelease[], latest = "1.2.0") =>
    releases.filter((r) => canGoLive(r, { latest, releases } as MobilePlatform)).map((r) => r.id);

  it("offers one button per version, on the newest record", () => {
    expect(
      live([release("submit", "1.10.0", { kind: "submit" }), release("build", "1.10.0")]),
    ).toEqual(["submit"]);
  });
  it("leaves out old, failed, internal, unknown and marked versions", () => {
    expect(
      live([
        release("old", "1.1.9"),
        release("failed", "1.3.0", { status: "errored" }),
        release("internal", "1.4.0", { distribution: "internal" }),
        release("unknown", null, { kind: "submit" }),
        release("marked", "1.5.0", { store_live_at: "2026-12-25T10:00:00Z" }),
        release("same", "1.5.0"),
      ]),
    ).toEqual([]);
  });
});

it("tells which part a minimum blocks, apart from unknown versions", () => {
  const rows = [row("1.9.0", 1), row("1.10.0", 2), row("unknown", 1)];
  expect(shareBelow(rows, "1.10.0")).toEqual({ total: 4, below: 0.25, unknown: 0.25 });
  expect(shareBelow([], "1.10.0")).toEqual({ total: 0, below: 0, unknown: 0 });
});

it("adds requests up, newest version first and unknown last", () => {
  const t = requestTotals([
    row("unknown", 9),
    row("1.9.0", 1),
    row("1.10.0", 2, "g"),
    row("1.10.0", 3),
  ]);
  expect(t.versions.map((v) => [v.key, v.n])).toEqual([
    ["1.10.0", 5],
    ["1.9.0", 1],
    ["unknown", 9],
  ]);
  expect(t.updates.map((u) => [u.key, u.n])).toEqual([
    ["", 13],
    ["g", 2],
  ]);
});

it("never rounds a small part to zero", () => {
  expect([requestPercent(0), requestPercent(0.004), requestPercent(0.126)]).toEqual([
    "%0",
    "%1'den az",
    "%13",
  ]);
});
