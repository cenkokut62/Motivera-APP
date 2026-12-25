// The receipt reader's worker, engine and Turkish data are served from our own origin, so no third party sees a
// receipt and the content security policy stays closed. Copied from node_modules, never committed.
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const root = (name, from = require) => dirname(from.resolve(`${name}/package.json`));
const lib = root("tesseract.js");
const core = root("tesseract.js-core", createRequire(join(lib, "package.json")));
const out = join(import.meta.dirname, "../public/ocr");

mkdirSync(out, { recursive: true });
cpSync(join(lib, "dist/worker.min.js"), join(out, "worker.min.js"));
for (const file of readdirSync(core))
  if (file.endsWith("-lstm.wasm.js")) cpSync(join(core, file), join(out, file));
cpSync(
  join(root("@tesseract.js-data/tur"), "4.0.0_best_int/tur.traineddata.gz"),
  join(out, "tur.traineddata.gz"),
);
