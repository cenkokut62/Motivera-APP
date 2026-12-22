import { AUDIT_COLUMNS, type AuditFilter, type AuditPerson, type AuditRow } from "@motivera/shared";
import { supabase } from "./supabase";

/** One page of the audit log of a firm, or of HQ itself (null), newest first; null when it failed. RLS decides who may read it. */
export async function loadAudit(
  tenantId: string | null,
  f: AuditFilter,
  before: number | null,
  limit: number,
): Promise<AuditRow[] | null> {
  let q = supabase
    .from("audit_log")
    .select(AUDIT_COLUMNS)
    .order("id", { ascending: false })
    .limit(limit);
  q = tenantId ? q.eq("tenant_id", tenantId) : q.is("tenant_id", null);
  if (f.actions) q = q.in("action", f.actions);
  if (f.actors) q = q.in("actor_user_id", f.actors);
  if (f.actors === null) q = q.is("actor_user_id", null);
  if (f.from) q = q.gte("created_at", f.from);
  if (f.until) q = q.lt("created_at", f.until);
  if (before !== null) q = q.lt("id", before);
  const { data } = await q;
  return data as unknown as AuditRow[] | null;
}

export async function loadAuditPeople(tenantId: string | null): Promise<AuditPerson[] | null> {
  const { data } = await supabase.rpc("audit_people", { p_tenant_id: tenantId });
  return data as AuditPerson[] | null;
}
