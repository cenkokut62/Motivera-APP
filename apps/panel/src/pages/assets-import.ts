import { t } from "@motivera/ui/i18n";
import type { CellValue } from "./employee-import";

export interface AssetRow {
  /** Row number in the file or the pasted text. */
  line: number;
  tag: string;
  name: string;
  category: string;
  serial_no: string;
  error?: string;
}

export const ASSET_COLUMNS = [t("Zimmet no *"), t("Ad *"), t("Kategori"), t("Seri no")];
/** The RPC takes at most this many rows at once and saves all of them or none. */
export const MAX_ROWS = 200;
/** Lengths of public.assets. */
export const ASSET_MAX = { tag: 40, name: 150, category: 60, serial_no: 80, note: 500 } as const;

/** Zimmet numbers are unique without regard to case, as in the database index. */
export const tagKey = (tag: string) => tag.trim().toLowerCase();

const headerKey = (cell: string) => cell.replace(/[.*]/g, "").trim().toLocaleLowerCase("tr-TR");
/** A title row: the template's first column, in Turkish or in the screen's language. */
const isHeader = (cell: string) =>
  /^zimmet\s*(no|numarası)?$/.test(headerKey(cell)) || // i18n-stored
  headerKey(cell) === headerKey(ASSET_COLUMNS[0]!);

/** Cells of pasted or CSV text: tab, else semicolon, else comma; quoted cells may hold the separator. */
export function textCells(text: string): string[][] {
  const sep = text.includes("\t") ? "\t" : text.includes(";") ? ";" : ",";
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => {
      const cells = [""];
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i]!;
        if (quoted && c === '"' && line[i + 1] === '"') {
          cells[cells.length - 1] += '"';
          i++;
        } else if (c === '"' && (quoted || !cells.at(-1)!.trim())) quoted = !quoted;
        else if (c === sep && !quoted) cells.push("");
        else cells[cells.length - 1] += c;
      }
      return cells;
    });
}

/** CSV from Excel in Turkish Windows is windows-1254, not UTF-8. */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

/** Rows with what stops them from being saved; a title row and empty rows are left out. */
export function parseAssets(cells: CellValue[][], taken: Set<string>): AssetRow[] {
  const seen = new Set<string>();
  return cells
    .map((row, i) => {
      const [tag = "", name = "", category = "", serial_no = ""] = row.map((c) =>
        String(c ?? "").trim(),
      );
      return { line: i + 1, tag, name, category, serial_no };
    })
    .filter((r) => r.tag || r.name || r.category || r.serial_no)
    .filter((r, i) => i > 0 || !isHeader(r.tag))
    .map((r) => {
      const key = tagKey(r.tag);
      const long = (["tag", "name", "category", "serial_no"] as const).find(
        (k) => r[k].length > ASSET_MAX[k],
      );
      const error = !r.tag
        ? t("Zimmet numarası yok")
        : !r.name
          ? t("Ad yok")
          : long
            ? t("En çok {max} karakter olabilir: {field}", {
                max: ASSET_MAX[long],
                field: {
                  tag: t("zimmet no"),
                  name: t("ad"),
                  category: t("kategori"),
                  serial_no: t("seri no"),
                }[long],
              })
            : taken.has(key)
              ? t("Bu numara firmada kayıtlı")
              : seen.has(key)
                ? t("Bu numara listede iki kez var")
                : undefined;
      if (key) seen.add(key);
      return error ? { ...r, error } : r;
    });
}

/** The number after the highest one of the most used prefix: ZMT-007 gives ZMT-008. */
export function nextTag(tags: string[]): string {
  const groups = new Map<string, { count: number; max: number; width: number }>();
  for (const tag of tags) {
    const m = /^(.*?)(\d{1,9})$/.exec(tag.trim());
    if (!m) continue;
    const g = groups.get(m[1]!) ?? { count: 0, max: 0, width: 0 };
    groups.set(m[1]!, {
      count: g.count + 1,
      max: Math.max(g.max, Number(m[2])),
      width: Math.max(g.width, m[2]!.length),
    });
  }
  const best = [...groups].sort((a, b) => b[1].count - a[1].count)[0];
  return best ? best[0] + String(best[1].max + 1).padStart(best[1].width, "0") : "";
}
