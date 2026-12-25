-- "employees.view reads employees" asked has_permission once per row (about 1 ms each). The firms where
-- the caller holds a permission are the same for every row, so they are read once per statement.
-- The rule itself stays in private.has_permission; this only narrows which firms it is asked about.
create function private.permitted_tenants(p_key text)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select c.id
  from (
    select t.id from public.tenants t where t.owner_user_id = (select auth.uid())
    union
    select ra.tenant_id from public.role_assignments ra where ra.user_id = (select auth.uid())
    union
    select s.tenant_id from private.support_sessions s
    where s.user_id = (select auth.uid()) and s.ended_at is null and s.ends_at > now()
  ) c
  where private.has_permission(c.id, p_key)
$$;
revoke all on function private.permitted_tenants(text) from public;
grant execute on function private.permitted_tenants(text) to authenticated;

alter policy "employees.view reads employees" on public.employees
  using (tenant_id = any (array(select private.permitted_tenants('employees.view')))
    or private.scoped_access(id, 'employees.view')
    or (user_id = (select auth.uid()) and private.own_card(id)));
