import { expect, it } from "vitest";
import { TENANT_VIEWS, readListFilters, writeListFilters } from "./tenant-list";

const now = Date.parse("2026-12-24T09:00:00Z");
const firm = {
  status: "trial",
  trialEndsAt: "2026-12-30T09:00:00Z",
  subscription: null,
  setupDone: 2,
  setupTotal: 6,
  health: "watch",
};
const views = (t: typeof firm | object) =>
  Object.keys(TENANT_VIEWS).filter((k) => TENANT_VIEWS[k]!.match({ ...firm, ...t }, now));

it("puts a firm in the views that call for action", () => {
  expect(views({})).toEqual(["tumu", "deneme-bitiyor", "kurulum-yarim"]);
  expect(views({ trialEndsAt: "2027-01-02T09:00:00Z", setupDone: 6 })).toEqual(["tumu"]);
  expect(views({ status: "active", subscription: "past_due", setupDone: 6 })).toEqual([
    "tumu",
    "odeme-alinamadi",
  ]);
  expect(views({ status: "locked", health: "risk" })).toEqual(["tumu", "riskli", "kilitli"]);
  expect(views({ status: "anonymization_ready" })).toEqual(["tumu", "anonimlestirme"]);
  expect(views({ status: "anonymized", subscription: "past_due" })).toEqual(["tumu"]);
});

it("keeps the filters in the address and reads them back", () => {
  const map = {
    durum: { column: "status" },
    kayit: { column: "createdAt", range: true },
    calisan: { column: "employees", range: true },
  };
  const filters = {
    query: "ege",
    columns: [
      { id: "status", value: ["trial", "active"] },
      { id: "createdAt", value: ["2026-12-01", ""] },
      { id: "employees", value: ["", "50"] },
    ],
  };
  const text = writeListFilters(filters, map).toString();
  expect(readListFilters(new URLSearchParams(text), map)).toEqual(filters);
  expect(writeListFilters({ query: " ", columns: [] }, map).toString()).toBe("");
  expect(readListFilters(new URLSearchParams("durum=,&kayit=..&calisan=5"), map).columns).toEqual([
    { id: "employees", value: ["5", ""] },
  ]);
});
