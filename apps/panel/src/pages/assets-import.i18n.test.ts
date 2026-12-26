import { expect, it, vi } from "vitest";
import de from "../locales/de";

it("skips the title row in German and in Turkish", async () => {
  // Column labels are built when the module is first read, so the catalog goes in before it.
  vi.resetModules();
  const { loadCatalog } = await import("@motivera/ui/i18n");
  loadCatalog("de", de);
  const { ASSET_COLUMNS, parseAssets } = await import("./assets-import");
  for (const head of [ASSET_COLUMNS[0]!, "Zimmet no *"]) {
    const rows = parseAssets([[head], ["ZMT-1", "Laptop"]], new Set());
    expect(rows.map((r) => r.tag)).toEqual(["ZMT-1"]);
  }
});
