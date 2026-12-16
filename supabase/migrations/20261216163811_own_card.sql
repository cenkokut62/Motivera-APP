-- The person's own card on mobile (PR 2.4b, doc §6): every card holder reads their own card,
-- personal fields, languages, certificates and photo without any role, and edits their own
-- emergency contact, languages and certificates. Cards that have left are not "own" any more.
-- The existing policies are widened (one permissive policy per command stays, as before).

create function private.own_card(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    where e.id = p_employee_id and e.user_id = (select auth.uid()) and e.status <> 'left')
$$;

alter policy "employees.view reads employees" on public.employees
  using (private.has_permission(tenant_id, 'employees.view')
    or private.scoped_access(id, 'employees.view')
    or (user_id = (select auth.uid()) and status <> 'left'));

alter policy "employees.personal.view reads personal" on public.employee_personal
  using (private.has_permission(tenant_id, 'employees.personal.view')
    or private.scoped_access(employee_id, 'employees.personal.view')
    or private.own_card(employee_id));

alter policy "employees.view reads languages" on public.employee_languages
  using (private.can_on_employee(employee_id, 'employees.view') or private.own_card(employee_id));
alter policy "employees.edit adds languages" on public.employee_languages
  with check (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));
alter policy "employees.edit changes languages" on public.employee_languages
  using (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id))
  with check (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));
alter policy "employees.edit deletes languages" on public.employee_languages
  using (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));

alter policy "employees.view reads certificates" on public.employee_certificates
  using (private.can_on_employee(employee_id, 'employees.view') or private.own_card(employee_id));
alter policy "employees.edit adds certificates" on public.employee_certificates
  with check (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));
alter policy "employees.edit changes certificates" on public.employee_certificates
  using (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id))
  with check (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));
alter policy "employees.edit deletes certificates" on public.employee_certificates
  using (private.can_on_employee(employee_id, 'employees.edit') or private.own_card(employee_id));

-- The own photo, also for the panel navbar of a user without employees.view.
alter policy "employees.view reads avatars" on storage.objects
  using (bucket_id = 'avatars' and (
    private.has_permission_somewhere(private.avatar_tenant(name), 'employees.view')
    or exists (select 1 from public.employees e
      where e.avatar_path = name and e.user_id = (select auth.uid()) and e.status <> 'left')));

-- Emergency contact only: an own-row update policy would open every granted column (the phone).
-- All three together; empty clears the contact.
create function public.set_my_emergency_contact(p_employee_id uuid, p_name text, p_relation text,
  p_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.own_card(p_employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (nullif(btrim(p_name), '') is null) <> (p_relation is null)
    or (nullif(btrim(p_name), '') is null) <> (p_phone is null) then
    raise exception 'Acil durum kişisinin adı, yakınlığı ve telefonu birlikte girilir.'
      using errcode = 'P0001';
  end if;
  update public.employee_personal set emergency_name = nullif(btrim(p_name), ''),
    emergency_relation = p_relation, emergency_phone = p_phone
  where employee_id = p_employee_id;
end
$$;

revoke all on function private.own_card(uuid) from public, anon;
grant execute on function private.own_card(uuid) to authenticated;
revoke all on function public.set_my_emergency_contact(uuid, text, text, text) from public, anon;
grant execute on function public.set_my_emergency_contact(uuid, text, text, text) to authenticated;
