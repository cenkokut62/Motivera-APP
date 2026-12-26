import { readFileSync } from "node:fs";
import { serverTexts } from "@motivera/shared";
import { describe, expect, it } from "vitest";
import { CATALOGS } from "./locales";

/** What the BFF routes used by the panel and the app say in Turkish must be translatable. */
const ROUTES = ["auth", "signup", "tenant-invite", "sms-hook"];

describe("BFF messages", () => {
  it("are all in a translation list", async () => {
    const catalog = { ...(await CATALOGS.de()).default, ...serverTexts("de") };
    const said = ROUTES.flatMap((name) => {
      const source = readFileSync(
        new URL(`../../bff/src/routes/${name}.ts`, import.meta.url),
        "utf8",
      ).replace(/^\s*(\/\/|\/?\*).*$/gm, "");
      return [...source.matchAll(/"([A-ZÇĞİÖŞÜ0-9][^"\n]* [^"\n]*)"/g)]
        .map((m) => m[1]!)
        .filter((s) => /[çğıöşüÇĞİÖŞÜ]|^Bu /.test(s));
    });
    expect(said.length).toBeGreaterThan(8);
    expect(said.filter((s) => !(s in catalog))).toEqual([]);
  });
});
