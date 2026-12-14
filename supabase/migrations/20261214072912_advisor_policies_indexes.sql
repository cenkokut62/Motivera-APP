-- Advisor fixes after rbac_core (performance lints 0006 and 0001). No behavior change.

-- 0006 multiple_permissive_policies: one SELECT policy per table for authenticated (members + HQ).
drop policy "members read own tenants" on public.tenants;
drop policy "hq read all tenants" on public.tenants;
create policy "members and hq read tenants"
  on public.tenants for select to authenticated
  using (id in (select private.user_tenant_ids()) or (select private.is_hq()));

drop policy "members read memberships of own tenants" on public.tenant_members;
drop policy "hq read all memberships" on public.tenant_members;
create policy "members and hq read memberships"
  on public.tenant_members for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()) or (select private.is_hq()));

-- 0001 unindexed_foreign_keys: cover the composite (role_id, tenant_id) foreign keys.
create index role_permissions_role_id_tenant_id_idx on public.role_permissions (role_id, tenant_id);
create index role_assignments_role_id_tenant_id_idx on public.role_assignments (role_id, tenant_id);
