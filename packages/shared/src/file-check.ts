import { phrase } from "./say";

/** First bytes each allowed extension must start with. */
const MAGIC: Record<string, string[]> = {
  pdf: ["%PDF"],
  png: ["\x89PNG"],
  jpg: ["\xff\xd8\xff"],
  jpeg: ["\xff\xd8\xff"],
  webp: ["RIFF"],
  docx: ["PK\x03\x04"],
  xlsx: ["PK\x03\x04"],
  doc: ["\xd0\xcf\x11\xe0"],
  xls: ["\xd0\xcf\x11\xe0"],
};

/** Windows, Linux and macOS programs, and scripts. */
const PROGRAMS = [
  "MZ",
  "\x7fELF",
  "\xfe\xed\xfa\xce",
  "\xfe\xed\xfa\xcf",
  "\xce\xfa\xed\xfe",
  "\xcf\xfa\xed\xfe",
  "\xca\xfe\xba\xbe",
  "#!",
];

/** Byte for byte, so the signatures above compare as plain strings. */
function text(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

const VBA_STORAGE = "_VBA_PROJECT".split("").join("\x00");

/**
 * Why a picked file should not be uploaded, or null. Not a virus scan: it catches programs, files with macros and
 * files that are not what their name says. It runs in the uploader's browser.
 */
export async function contentProblem(file: Blob, name: string): Promise<string | null> {
  const body = text(new Uint8Array(await file.arrayBuffer()));
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (PROGRAMS.some((p) => body.startsWith(p)))
    return phrase("Program ya da betik dosyası yüklenemez.");
  if (MAGIC[ext] && !MAGIC[ext].some((m) => body.startsWith(m)))
    return phrase("Dosyanın içeriği .{ext} uzantısıyla uyuşmuyor.", { ext });
  // Names inside a zip and an old Office file are stored unpacked.
  if (body.includes("vbaProject.bin") || body.includes(VBA_STORAGE))
    return phrase("Makro içeren dosya yüklenemez. Makrosuz olarak kaydedip yeniden deneyin.");
  return null;
}
