import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HQ_PERMISSIONS, PERMISSIONS } from "./permissions";
import { RESERVED_TENANT_SLUGS } from "./tenant-slug";

// Migrations mark the lists they seed with `-- sync:<name>:start` / `-- sync:<name>:end`.
const dir = join(import.meta.dirname, "../../../supabase/migrations");
const sql = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(dir, f), "utf8"));

function blocks(name: string): string[] {
  const re = new RegExp(`-- sync:${name}:start([\\s\\S]*?)-- sync:${name}:end`, "g");
  return sql.flatMap((s) => [...s.matchAll(re)].map((m) => m[1]!));
}

describe("shared lists match the database seeds", () => {
  it("permission keys", () => {
    // shortcut: only additions are tracked; add a `sync:permissions-removed` block when a key is dropped.
    const keys = blocks("permissions").flatMap((b) =>
      [...b.matchAll(/\('([a-z_]+\.[a-z_.]+)',\s*'([a-z_]+)'\)/g)].map((m) => `${m[1]}|${m[2]}`),
    );
    const expected = Object.entries(PERMISSIONS).map(([k, v]) => `${k}|${v.module}`);
    expect(keys.sort()).toEqual(expected.sort());
  });

  it("HQ permission keys", () => {
    const keys = blocks("hq-permissions").flatMap((b) =>
      [...b.matchAll(/\('(hq\.[a-z_]+\.[a-z_]+)',\s*'([a-z_]+)'\)/g)].map((m) => `${m[1]}|${m[2]}`),
    );
    const expected = Object.entries(HQ_PERMISSIONS).map(([k, v]) => `${k}|${v.module}`);
    expect(keys.sort()).toEqual(expected.sort());
  });

  it("reserved tenant slugs (latest check constraint)", () => {
    const last = blocks("reserved-slugs").at(-1) ?? "";
    const slugs = [...last.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(slugs.sort()).toEqual([...RESERVED_TENANT_SLUGS].sort());
  });
});
