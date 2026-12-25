import type { SearchOption } from "@motivera/ui";
import { useEffect, useState } from "react";
import type { Lookup } from "../pages/employee-form";
import { supabase } from "./supabase";

const cache = new Map<string, Promise<SearchOption[]>>();
const byName = (a: SearchOption, b: SearchOption) => a.label.localeCompare(b.label, "tr");

async function read({ list, parent }: Lookup, tenantId: string): Promise<SearchOption[]> {
  if (list === "school") {
    const { data, error } = await supabase.rpc("school_names", { p_tenant_id: tenantId });
    if (error) throw error;
    return (data as string[]).map((s) => ({ value: s, label: s })).sort(byName);
  }
  // The longest list (a city's universities, a district's neighbourhoods) stays under the API's 1000 rows.
  const { data, error } = await supabase
    .from("reference_items")
    .select("name, detail")
    .eq("list", list)
    .eq("parent", parent);
  if (error) throw error;
  return data
    .map((r) => ({
      value: r.name as string,
      label: r.name as string,
      detail: (r.detail as string | null) ?? undefined,
    }))
    .sort(byName);
}

function load(lookup: Lookup, tenantId: string) {
  // The firm's own schools grow with every card, so they are not kept.
  if (lookup.list === "school") return read(lookup, tenantId);
  const key = `${lookup.list}:${lookup.parent}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = read(lookup, tenantId);
    cache.set(key, hit);
    // A failed or still empty list is asked again next time.
    hit.then(
      (o) => o.length || cache.delete(key),
      () => cache.delete(key),
    );
  }
  return hit;
}

/** Options of one card list; `lookup` undefined: nothing to load yet. */
export function useList(lookup: Lookup | undefined, tenantId: string) {
  const [state, setState] = useState<{
    options: SearchOption[];
    loading: boolean;
    failed: boolean;
  }>({ options: [], loading: false, failed: false });
  const list = lookup?.list;
  const parent = lookup?.parent ?? "";
  useEffect(() => {
    if (!list) return setState({ options: [], loading: false, failed: false });
    let live = true;
    setState({ options: [], loading: true, failed: false });
    load({ list, parent }, tenantId).then(
      (options) => live && setState({ options, loading: false, failed: false }),
      () => live && setState({ options: [], loading: false, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [list, parent, tenantId]);
  return state;
}
