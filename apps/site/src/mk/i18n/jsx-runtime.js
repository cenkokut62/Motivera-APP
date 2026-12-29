// Turkish text is the key: translates text children and labels as elements are made.
import * as R from "react/jsx-runtime";
import { find, lang, link, tr } from "./core";

const prim = (c) => typeof c === "string" || typeof c === "number";
function kids(c) {
  if (typeof c === "string") return tr(c);
  if (!Array.isArray(c)) return c;
  if (c.length > 1 && c.every(prim)) {
    const out = find(c.join("").trim());
    if (out !== undefined) return [out];
  }
  return c.map((x) => (typeof x === "string" ? tr(x) : x));
}
function wrap(p) {
  if (!p) return p;
  const n = { ...p };
  if (typeof n.href === "string" && n.href[0] === "#") n.href = link(n.href.slice(1));
  if (lang !== "tr") {
    if ("children" in n) n.children = kids(n.children);
    for (const k of ["aria-label", "alt", "placeholder", "text"])
      if (typeof n[k] === "string") n[k] = tr(n[k]);
    if (n.thousandSeparator && lang === "en") {
      n.thousandSeparator = ",";
      if (n.decimalSeparator) n.decimalSeparator = ".";
    }
  }
  return n;
}
export const Fragment = R.Fragment;
export const jsx = (t, p, k) => R.jsx(t, wrap(p), k);
export const jsxs = (t, p, k) => R.jsxs(t, wrap(p), k);
