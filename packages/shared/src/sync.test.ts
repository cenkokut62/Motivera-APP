import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_KEYS, permissionFeature } from "./features";
import { HQ_PERMISSIONS, MODULE_LABELS, PERMISSIONS, type PermissionKey } from "./permissions";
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

  it("every permission module has a label (the role editor lists modules by it)", () => {
    const modules = new Set(Object.values(PERMISSIONS).map((p) => p.module));
    expect(Object.keys(MODULE_LABELS).sort()).toEqual([...modules].sort());
  });

  it("HQ permission keys", () => {
    const keys = blocks("hq-permissions").flatMap((b) =>
      [...b.matchAll(/\('(hq\.[a-z_]+\.[a-z_]+)',\s*'([a-z_]+)'\)/g)].map((m) => `${m[1]}|${m[2]}`),
    );
    const expected = Object.entries(HQ_PERMISSIONS).map(([k, v]) => `${k}|${v.module}`);
    expect(keys.sort()).toEqual(expected.sort());
  });

  it("package features (latest list)", () => {
    const last = blocks("features").at(-1) ?? "";
    expect([...last.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual(FEATURE_KEYS);
  });

  it("permission → feature rule", () => {
    const body = sql.flatMap((s) => [
      ...s.matchAll(/function private\.permission_feature[\s\S]*?select case([\s\S]*?)end\n/g),
    ]);
    const rules = [...body.at(-1)![1]!.matchAll(/when (.+) then '([a-z_]+)'/g)].map((m) => ({
      feature: m[2],
      tests: [...m[1]!.matchAll(/p_key (like|=) '([^']+)'/g)],
    }));
    for (const key of Object.keys(PERMISSIONS) as PermissionKey[]) {
      const hit = rules.find((r) =>
        r.tests.some(([, op, v]) =>
          op === "=" ? key === v : key.startsWith(v!.replace(/%$/, "")),
        ),
      );
      expect([key, permissionFeature(key)]).toEqual([key, hit?.feature]);
    }
  });

  it("reserved tenant slugs (latest check constraint)", () => {
    const last = blocks("reserved-slugs").at(-1) ?? "";
    const slugs = [...last.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(slugs.sort()).toEqual([...RESERVED_TENANT_SLUGS].sort());
  });
});
