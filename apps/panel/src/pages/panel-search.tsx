import { GlobalSearch, type GlobalSearchItem, useSearchRecords } from "@motivera/ui";
import { SupportContext } from "@motivera/ui/support";
import { LifeBuoy, Workflow } from "lucide-react";
import { useCallback, useContext, useMemo } from "react";
import { useNavigate } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { supportMode } from "../lib/support-mode";

const PAGE_ROWS = 1000;

/** Every employee the person may read; one answer of the API holds at most 1000 rows. */
async function loadEmployees(panel: PanelState): Promise<GlobalSearchItem[]> {
  const out: GlobalSearchItem[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from("employees")
      .select("id, first_name, last_name, employee_no, title")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .order("id")
      .range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    for (const e of data)
      out.push({
        key: `employee-${e.id}`,
        group: "Personel",
        label: `${e.first_name} ${e.last_name}`,
        detail: [e.employee_no, e.title].filter(Boolean).join(", "),
        icon: <MODULE_ICONS.personel />,
        to: `/${panel.slug}/personel/${e.id}`,
      });
    if (data.length < PAGE_ROWS) return out;
  }
}

async function loadFlows(panel: PanelState): Promise<GlobalSearchItem[]> {
  const { data, error } = await supabase
    .from("flows")
    .select("id, name")
    .eq("tenant_id", panel.tenantId)
    .order("name");
  if (error) throw error;
  return data.map((f) => ({
    key: `flow-${f.id}`,
    group: "Akışlar",
    label: f.name as string,
    icon: <Workflow />,
    to: `/${panel.slug}/akislar/${f.id}`,
  }));
}

/** Pages, people, flows and support tickets. The typed text never leaves the browser. */
export function PanelSearch({ panel, pages }: { panel: PanelState; pages: GlobalSearchItem[] }) {
  const navigate = useNavigate();
  const tickets = useContext(SupportContext)?.tickets;
  const load = useCallback(async () => {
    // A support session records every page it opens; a search would show names without a record.
    if (panel.locked || supportMode) return [];
    const flows =
      panel.features.has("flows") &&
      (panel.permissions.has("flows.view") || panel.permissions.has("flows.manage"));
    const lists = await Promise.all([
      panel.permissions.has("employees.view") ? loadEmployees(panel) : [],
      flows ? loadFlows(panel) : [],
    ]);
    return lists.flat();
  }, [panel]);
  const { records, ...state } = useSearchRecords(load);
  const items = useMemo(
    () => [
      ...pages,
      ...records,
      ...(tickets ?? []).map((t): GlobalSearchItem => ({
        key: `ticket-${t.id}`,
        group: "Destek kayıtları",
        label: t.subject,
        detail: `#${t.number}`,
        icon: <LifeBuoy />,
        to: `/${panel.slug}/destek/${t.id}`,
      })),
    ],
    [pages, records, tickets, panel.slug],
  );
  return (
    <GlobalSearch
      {...state}
      items={items}
      suggestions={pages.slice(0, 6)}
      placeholder={
        panel.permissions.has("employees.view") && !supportMode && !panel.locked
          ? "Kişi, sayfa veya kayıt ara"
          : "Sayfa ara"
      }
      onPick={(to) => navigate(to)}
    />
  );
}
