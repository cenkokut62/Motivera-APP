import { GlobalSearch, type GlobalSearchItem, useSearchRecords } from "@motivera/ui";
import { useSupportState } from "@motivera/ui/support";
import { Building2, LifeBuoy, Package } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import type { HqState } from "../lib/hq";
import { loadPlans } from "../lib/plans";
import { supabase } from "../lib/supabase";

const PAGE_ROWS = 1000;

/** One answer of the API holds at most 1000 rows. */
async function loadFirms(): Promise<GlobalSearchItem[]> {
  const out: GlobalSearchItem[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from("tenants")
      .select("id, name, slug")
      .order("name")
      .order("id")
      .range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    for (const t of data)
      out.push({
        key: `firm-${t.id}`,
        group: "Firmalar",
        label: t.name,
        detail: `panel.motivera.app/${t.slug}`,
        icon: <Building2 />,
        to: `/firmalar/${t.id}`,
      });
    if (data.length < PAGE_ROWS) return out;
  }
}

/** Pages, firms, support tickets and packages. The typed text never leaves the browser. */
export function HqSearch({ hq, pages }: { hq: HqState; pages: GlobalSearchItem[] }) {
  const navigate = useNavigate();
  const { tickets } = useSupportState();
  const load = useCallback(async () => {
    const [firms, plans] = await Promise.all([
      hq.permissions.has("hq.tenants.view") ? loadFirms() : [],
      hq.permissions.has("hq.plans.manage") ? loadPlans() : [],
    ]);
    return [
      ...firms,
      ...plans.map((p): GlobalSearchItem => ({
        key: `plan-${p.id}`,
        group: "Paketler",
        label: p.name,
        icon: <Package />,
        to: `/paketler/${p.id}`,
      })),
    ];
  }, [hq]);
  const { records, ...state } = useSearchRecords(load);
  const items = useMemo(
    () => [
      ...pages,
      ...records,
      ...(tickets ?? []).map((t): GlobalSearchItem => ({
        key: `ticket-${t.id}`,
        group: "Destek kayıtları",
        label: t.subject,
        detail: `#${t.number}, ${t.tenant_name}`,
        icon: <LifeBuoy />,
        to: `/destek/${t.id}`,
      })),
    ],
    [pages, records, tickets],
  );
  return (
    <GlobalSearch
      {...state}
      items={items}
      suggestions={pages.slice(0, 6)}
      placeholder="Firma, kayıt veya sayfa ara"
      onPick={(to) => navigate(to)}
    />
  );
}
