-- A locked tenant closes the own card too (doc §17: "kilitli firmada kimse okuyamaz"; §14: employees
-- cannot sign in). PR 2.4b opened the own card on user_id alone, so it stayed readable after the lock.
-- Same open statuses as has_permission and scoped_access.

create or replace function private.own_card(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    where e.id = p_employee_id and e.user_id = (select auth.uid()) and e.status <> 'left')
$$;

alter policy "employees.view reads employees" on public.employees
  using (private.has_permission(tenant_id, 'employees.view')
    or private.scoped_access(id, 'employees.view')
    or (user_id = (select auth.uid()) and private.own_card(id)));

alter policy "employees.view reads avatars" on storage.objects
  using (bucket_id = 'avatars' and (
    private.has_permission_somewhere(private.avatar_tenant(name), 'employees.view')
    or exists (select 1 from public.employees e
      where e.avatar_path = name and e.user_id = (select auth.uid()) and private.own_card(e.id))));
