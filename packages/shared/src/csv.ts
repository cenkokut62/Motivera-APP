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
