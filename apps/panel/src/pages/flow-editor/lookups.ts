import type { PanelState } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import type { Rule } from "./expr";
import type { Lookups } from "./flow-values";

/** The firm's own lists a flow can name, and the published rules of its policies. */
export async function fetchAll(panel: PanelState) {
  const t = panel.tenantId;
  const [
    roles,
    positions,
    people,
    departments,
    locations,
    organizations,
    tenant,
    policies,
    flows,
    hooks,
    custom,
  ] = await Promise.all([
    supabase.from("roles").select("id, name").eq("tenant_id", t).order("name").limit(200),
    supabase.from("positions").select("id, name").eq("tenant_id", t).order("name").limit(500),
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", t)
      .neq("status", "left")
      .order("first_name")
      .limit(500),
    supabase.from("departments").select("id, name").eq("tenant_id", t).order("name").limit(500),
    supabase.from("locations").select("id, name").eq("tenant_id", t).order("name").limit(500),
    supabase.from("organizations").select("id, name").eq("tenant_id", t).order("name").limit(500),
    supabase.from("tenants").select("payroll_data_enabled").eq("id", t).maybeSingle(),
    supabase
      .from("policies")
      .select(
        "id, name, policy_versions(policy_parameters(code, label, sentence, type, unit, options, option_labels, value, sort))",
      )
      .eq("tenant_id", t)
      .eq("policy_versions.status", "published")
      .order("name"),
    supabase
      .from("flow_versions")
      .select("definition, flows!inner(id, name, enabled)")
      .eq("flows.enabled", true)
      .eq("tenant_id", t)
      .eq("status", "published")
      .eq("definition->trigger->>kind", "manual"),
    supabase.rpc("webhook_endpoints", { p_tenant_id: t }),
    supabase
      .from("custom_fields")
      .select("id, label, kind, options")
      .eq("tenant_id", t)
      .neq("kind", "file")
      .order("position")
      .limit(200),
  ]);
  const closed: string[] = [];
  // Unknown (no permission to see the setting) stays offered; the database refuses what is closed.
  if (!panel.features.has("hr_payroll") || tenant.data?.payroll_data_enabled === false)
    closed.push("salary");
  if (!panel.features.has("hr_discipline")) closed.push("discipline");
  if (!panel.features.has("leave")) closed.push("leave");
  if (!panel.features.has("expense")) closed.push("expense");
  if (!panel.features.has("advance")) closed.push("advance");
  const lookups: Lookups = {
    roles: roles.data ?? [],
    positions: positions.data ?? [],
    people: (people.data ?? []).map((x) => ({ id: x.id, name: `${x.first_name} ${x.last_name}` })),
    departments: departments.data ?? [],
    locations: locations.data ?? [],
    organizations: organizations.data ?? [],
    closed,
    custom: custom.data ?? [],
    flows: ((flows.data ?? []) as unknown as { flows: { id: string; name: string } }[]).map(
      (v) => v.flows,
    ),
    endpoints: ((hooks.data ?? []) as { id: string; name: string; host: string }[]).map((e) => ({
      id: e.id,
      name: `${e.name} (${e.host})`,
    })),
  };
  return {
    lookups,
    policies: (policies.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      rules: (p.policy_versions[0]?.policy_parameters ?? []).toSorted(
        (a, b) => a.sort - b.sort,
      ) as unknown as Rule[],
    })),
  };
}
