// Price cards and the comparison table, from the packages HQ keeps (BFF GET /v1/plans). No price lives in code.
import { discountOf } from "@motivera/shared";
import { createContext, useContext } from "react";
import { COMPARE, UI } from "./help";
import { lang } from "./i18n/core";

export const PlansContext = createContext([]);
export const usePlans = () => useContext(PlansContext);

/** The yearly discount in percent when every package has the same one; null otherwise. */
export function yearlyDiscount(plans) {
  const all = new Set(plans.map((p) => Math.round(discountOf(p.monthlyPrice, p.yearlyPrice))));
  const [one] = all;
  return all.size === 1 && one > 0 ? one : null;
}

export const has = (plan, keys) => keys.some((k) => plan.features.includes(k));

function limits(p) {
  const out = [];
  if (p.features.includes("flows"))
    out.push(["Route", p.flowLimit === null ? "Sınırsız onay akışı" : `${p.flowLimit} onay akışı`]);
  if (p.storageGb !== null && p.smsPerMonth !== null)
    out.push(["CloudDownload", `${p.storageGb} GB depolama, ayda ${p.smsPerMonth} SMS`]);
  return out;
}

/** What one card lists: everything, or what it adds to the package before it when it holds all of that one. */
export function card(plans, i) {
  const p = plans[i];
  const prev = plans[i - 1];
  const builds = !!prev && prev.features.every((f) => p.features.includes(f));
  const rows = COMPARE.filter(
    ([, keys]) => !keys.includes("flows") && has(p, keys) && !(builds && has(prev, keys)),
  ).map(([label, , icon]) => [icon, label]);
  // HQ writes these in Turkish only, so other languages leave them out.
  const own = lang === "tr" ? p.highlights.map((x) => ["CheckCheck", x]) : [];
  return {
    plus: builds ? "Bir alt paketteki her şey, artı:" : null,
    list: [...rows, ...own, ...limits(p)],
  };
}

/** The limit rows of the comparison table. */
export const limitRows = (plans) => [
  [UI.minSeats, plans.map((p) => p.minSeats)],
  [UI.flowCount, plans.map((p) => p.flowLimit ?? UI.unlimited)],
  [UI.storage, plans.map((p) => (p.storageGb === null ? UI.unlimited : `${p.storageGb} GB`))],
  [UI.sms, plans.map((p) => p.smsPerMonth ?? UI.unlimited)],
];
