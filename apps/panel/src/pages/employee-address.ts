import { STATUS } from "./employee-form";

/** Table columns whose filter is written to the address, and the name each has there. */
const IN_ADDRESS: Record<string, string> = {
  department: "departman",
  status: "durum",
  location: "lokasyon",
  panel: "panel",
};
/** Everyone still here: written as ?durum=calisan. */
const here = () => Object.keys(STATUS).filter((s) => s !== "left");

export interface ListFilters {
  query: string;
  columns: { id: string; value: unknown }[];
}

export function readAddress(address: URLSearchParams): ListFilters {
  return {
    query: address.get("ara") ?? "",
    columns: Object.entries(IN_ADDRESS).flatMap(([id, name]) => {
      const value = address.getAll(name).flatMap((v) => (v === "calisan" ? here() : [v]));
      return value.length ? [{ id, value }] : [];
    }),
  };
}

/** The address with these filters in it; what else it carried stays. */
export function writeAddress(address: URLSearchParams, { query, columns }: ListFilters) {
  const next = new URLSearchParams(address);
  for (const name of ["ara", ...Object.values(IN_ADDRESS)]) next.delete(name);
  if (query) next.set("ara", query);
  for (const { id, value } of columns) {
    const name = IN_ADDRESS[id];
    if (!name || !Array.isArray(value)) continue;
    const all = here();
    if (name === "durum" && value.length === all.length && all.every((s) => value.includes(s)))
      next.set(name, "calisan");
    else for (const v of value) next.append(name, String(v));
  }
  return next;
}
