import { supabase } from "../lib/supabase";

export interface Named {
  id: string;
  name: string;
}
export interface OrgPerson extends Named {
  position_id: string;
  status?: string;
  location_id?: string | null;
  manager_employee_id?: string | null;
  deputy_employee_id?: string | null;
}
export interface OrgData {
  organizations: (Named & {
    ladder?: Record<string, string>;
    report_limit?: number;
    head_approval?: boolean;
  })[];
  /** Which projects a shared department looks after. */
  services?: { department_id: string; project_id: string; contact_employee_id: string | null }[];
  /** Monthly expense budgets; empty without org.edit. */
  budgets?: { department_id: string; amount: number }[];
  locations: (Named & { organization_id: string })[];
  departments: (Named & {
    organization_id: string;
    /** The department it sits under; none: directly under the organization. */
    parent_department_id?: string | null;
    manager_employee_id?: string | null;
    kind?: "executive" | "department" | "project" | "region" | "team";
    manager_title?: string | null;
    serves_all?: boolean;
  })[];
  /** Active staff with the position they hold; empty when the viewer lacks employees.view. */
  people: OrgPerson[];
  teams: (Named & { department_id: string })[];
  positions: Position[];
  /** Tenant lists the card picks from (PR 2.2b-1). */
  salaryBands: Named[];
  costCenters: Named[];
  workCalendars: Named[];
  /** Added to the hire date as the probation end: ISO 8601 "P2M" or "P45D"; none: not filled in. */
  probationPeriod?: string | null;
  /** The tenant's own card fields (PR 2.2b-2), in display order. */
  customFields: CustomField[];
  /** File fields hold no value on the card: they are filled in the documents section. */
  fileFields?: CustomField[];
  /** People holding each position (not left); null when the viewer lacks employees.view. */
  filled: Record<string, number> | null;
}
export interface CustomField {
  id: string;
  label: string;
  kind: "text" | "number" | "date" | "select" | "multi" | "boolean" | "person" | "file";
  options: string[] | null;
  /** Stored with personal data (employees.personal.*), else with work data. */
  personal: boolean;
  organization_id: string | null;
  department_id: string | null;
  listable: boolean;
  position: number;
}
export interface Position extends Named {
  department_id: string;
  team_id: string | null;
  location_id: string | null;
  parent_position_id: string | null;
  /** Planned staff count; null = no limit. Several employees can hold one position. */
  headcount: number | null;
  /** The head's or an unplaced person's position, made by the structure screen. */
  seat?: "head" | "unassigned" | null;
}

export async function loadOrg(tenantId: string, withStaff: boolean): Promise<OrgData> {
  const q = (t: string, cols: string) =>
    supabase.from(t).select(cols).eq("tenant_id", tenantId).order("name");
  const res = await Promise.all([
    q("organizations", "id, name, ladder, report_limit, head_approval"),
    q("locations", "id, name, organization_id"),
    q(
      "departments",
      "id, name, organization_id, parent_department_id, manager_employee_id, kind, manager_title, serves_all",
    ),
    q("teams", "id, name, department_id"),
    q(
      "positions",
      "id, name, department_id, team_id, location_id, parent_position_id, headcount, seat",
    ),
    q("salary_bands", "id, name"),
    q("cost_centers", "id, name"),
    q("work_calendars", "id, name"),
    supabase
      .from("custom_fields")
      .select(
        "id, label, kind, options, personal, organization_id, department_id, listable, position",
      )
      .eq("tenant_id", tenantId)
      .order("position")
      .order("created_at"),
    supabase.from("tenants").select("probation_period").eq("id", tenantId),
    supabase
      .from("department_services")
      .select("department_id, project_id, contact_employee_id")
      .eq("tenant_id", tenantId),
    supabase.from("department_budgets").select("department_id, amount").eq("tenant_id", tenantId),
  ]);
  const failed = res.find((r) => r.error);
  if (failed) throw failed.error;
  const [
    organizations,
    locations,
    departments,
    teams,
    positions,
    salaryBands,
    costCenters,
    workCalendars,
    customFields,
    tenant,
    services,
    budgets,
  ] = res.map((r) => r.data ?? []);
  let filled: Record<string, number> | null = null;
  const people: OrgPerson[] = [];
  if (withStaff) {
    // The API returns at most 1000 rows a call.
    for (let from = 0; ; from += 1000) {
      const staff = await supabase
        .from("employees")
        .select(
          "id, first_name, last_name, position_id, status, location_id, manager_employee_id, deputy_employee_id",
        )
        .eq("tenant_id", tenantId)
        .neq("status", "left")
        .order("first_name")
        .order("id")
        .range(from, from + 999);
      if (staff.error) throw staff.error;
      for (const e of staff.data)
        people.push({
          id: e.id,
          name: `${e.first_name} ${e.last_name}`,
          position_id: e.position_id,
          status: e.status,
          location_id: e.location_id,
          manager_employee_id: e.manager_employee_id,
          deputy_employee_id: e.deputy_employee_id,
        });
      if (staff.data.length < 1000) break;
    }
    filled = {};
    for (const p of people) filled[p.position_id] = (filled[p.position_id] ?? 0) + 1;
  }
  return {
    organizations,
    locations,
    departments,
    teams,
    positions,
    salaryBands,
    costCenters,
    workCalendars,
    customFields: (customFields as unknown as CustomField[]).filter((x) => x.kind !== "file"),
    fileFields: (customFields as unknown as CustomField[]).filter((x) => x.kind === "file"),
    probationPeriod: (tenant as { probation_period: string | null }[])[0]?.probation_period,
    people,
    filled,
    services,
    budgets,
  } as unknown as OrgData;
}
