-- Role scopes (doc §5, decision 2026-12-15): a role is assigned to a user with a scope: the whole
-- tenant, one organization, location, department or team, or "own team" (everyone below the user's
-- card in the manager chain, all levels). A scope narrows only person-bound permissions
-- (permissions.scopable: the personnel card keys except employees.create); tenant-wide keys (roles,
-- settings, billing, org structure, members) count only from a whole-tenant assignment.

------------------------------------------------------------------------------
-- Catalog flag and assignment targets
------------------------------------------------------------------------------
alter table public.permissions add column scopable boolean not null default false;
update public.permissions set scopable = true where key like 'employees.%' and key <> 'employees.create';

alter table public.role_assignments drop constraint role_assignments_scope_type_check;
alter table public.role_assignments drop constraint role_assignments_scope_id_check;
alter table public.role_assignments add constraint role_assignments_scope_target_check
  check ((scope_type in ('tenant', 'own_team')) = (scope_id is null));
create index role_assignments_scoped_idx on public.role_assignments (tenant_id, user_id)
  where scope_type <> 'tenant';

-- The target unit must exist in the same tenant. shortcut: an assignment whose unit is deleted later
-- stays and matches nobody (grants nothing); clean up in the role screen when units get archived.
create function private.check_role_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.scope_type not in ('tenant', 'own_team') and new.scope_id is not null and not exists (
    select 1 from public.organizations x
      where new.scope_type = 'organization' and x.id = new.scope_id and x.tenant_id = new.tenant_id
    union all select 1 from public.locations x
      where new.scope_type = 'location' and x.id = new.scope_id and x.tenant_id = new.tenant_id
    union all select 1 from public.departments x
      where new.scope_type = 'department' and x.id = new.scope_id and x.tenant_id = new.tenant_id
    union all select 1 from public.teams x
      where new.scope_type = 'team' and x.id = new.scope_id and x.tenant_id = new.tenant_id
  ) then
    raise exception 'invalid role scope' using errcode = '23503';
  end if;
  return new;
end
$$;

create trigger role_assignments_check_scope before insert or update on public.role_assignments
  for each row execute function private.check_role_scope();

------------------------------------------------------------------------------
-- Checks
------------------------------------------------------------------------------
-- Whole-tenant permission: only assignments with scope 'tenant' count (and the owner, as before).
create or replace function private.has_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and (
        (t.owner_user_id = (select auth.uid())
          and (t.status in ('trial', 'active')
            or (t.status in ('locked', 'anonymization_ready') and p_key = 'panel.access')))
        or (t.status in ('trial', 'active') and exists (
          select 1
          from public.role_assignments ra
          join public.role_permissions rp on rp.role_id = ra.role_id
          where ra.tenant_id = p_tenant_id
            and ra.user_id = (select auth.uid())
            and ra.scope_type = 'tenant'
            and rp.permission_key = p_key))
      )
  )
$$;

-- Cards below the caller's own card in this tenant, every level (employee_managers: direct manager,
-- else the single holder of the parent position). shortcut: recursive over the view on every check,
-- fine for hundreds of cards; materialize the chain if large tenants get slow.
create function private.subordinates(p_tenant_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive sub(id) as (
    select m.employee_id
    from public.employee_managers m
    join public.employees me on me.id = m.manager_employee_id
    where m.tenant_id = p_tenant_id and me.tenant_id = p_tenant_id and me.user_id = (select auth.uid())
    union
    select m.employee_id
    from public.employee_managers m
    join sub on m.manager_employee_id = sub.id
    where m.tenant_id = p_tenant_id
  )
  select id from sub
$$;

-- A scoped assignment of the caller gives p_key on this card.
create function private.scoped_access(p_employee_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    join public.positions p on p.id = e.position_id
    left join public.teams tm on tm.id = p.team_id
    join public.permissions pk on pk.key = p_key and pk.scopable
    join public.role_assignments ra on ra.tenant_id = e.tenant_id and ra.user_id = (select auth.uid())
      and ra.scope_type <> 'tenant'
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    where e.id = p_employee_id
      and case ra.scope_type
        when 'organization' then e.organization_id = ra.scope_id
        when 'location' then coalesce(e.location_id, p.location_id) = ra.scope_id
        when 'department' then ra.scope_id in (p.department_id, tm.department_id)
        when 'team' then p.team_id = ra.scope_id
        when 'own_team' then e.id in (select private.subordinates(e.tenant_id))
        else false
      end
  )
$$;

-- p_key on one card: whole tenant, or a scope that covers the card.
create function private.can_on_employee(p_employee_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
      where e.id = p_employee_id and private.has_permission(e.tenant_id, p_key))
    or private.scoped_access(p_employee_id, p_key)
$$;

-- p_key on at least some cards (menus, my_permissions, avatars).
create function private.has_permission_somewhere(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_tenant_id, p_key) or exists (
    select 1
    from public.role_assignments ra
    join public.tenants t on t.id = ra.tenant_id and t.status in ('trial', 'active')
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    join public.permissions pk on pk.key = p_key and pk.scopable
    where ra.tenant_id = p_tenant_id and ra.user_id = (select auth.uid()) and ra.scope_type <> 'tenant'
  )
$$;

revoke all on function private.check_role_scope(), private.subordinates(uuid),
  private.scoped_access(uuid, text), private.can_on_employee(uuid, text),
  private.has_permission_somewhere(uuid, text) from public, anon;
grant execute on function private.subordinates(uuid), private.scoped_access(uuid, text),
  private.can_on_employee(uuid, text), private.has_permission_somewhere(uuid, text) to authenticated;

create or replace function public.my_permissions(p_tenant_id uuid)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select p.key from public.permissions p where private.has_permission_somewhere(p_tenant_id, p.key)
$$;

------------------------------------------------------------------------------
-- Personnel card rows: whole tenant or in scope
------------------------------------------------------------------------------
drop policy "employees.view reads employees" on public.employees;
create policy "employees.view reads employees" on public.employees for select to authenticated
  using (private.has_permission(tenant_id, 'employees.view') or private.scoped_access(id, 'employees.view'));
drop policy "employees.edit changes employees" on public.employees;
create policy "employees.edit changes employees" on public.employees for update to authenticated
  using (private.has_permission(tenant_id, 'employees.edit') or private.scoped_access(id, 'employees.edit'))
  with check (private.has_permission(tenant_id, 'employees.edit') or private.scoped_access(id, 'employees.edit'));
drop policy "employees.personal.view reads personal" on public.employee_personal;
create policy "employees.personal.view reads personal" on public.employee_personal for select to authenticated
  using (private.has_permission(tenant_id, 'employees.personal.view')
    or private.scoped_access(employee_id, 'employees.personal.view'));
drop policy "employees.personal.edit changes personal" on public.employee_personal;
create policy "employees.personal.edit changes personal" on public.employee_personal for update to authenticated
  using (private.has_permission(tenant_id, 'employees.personal.edit')
    or private.scoped_access(employee_id, 'employees.personal.edit'))
  with check (private.has_permission(tenant_id, 'employees.personal.edit')
    or private.scoped_access(employee_id, 'employees.personal.edit'));
drop policy employee_consents_select on public.employee_consents;
create policy employee_consents_select on public.employee_consents for select to authenticated
using (private.can_on_employee(employee_id, 'employees.special.view') or private.is_own_card(employee_id));

-- Avatar paths carry no card id: a scoped holder reads and writes avatars of the whole tenant.
-- shortcut: paths are random per upload and listed only through cards the holder can read.
drop policy "employees.view reads avatars" on storage.objects;
create policy "employees.view reads avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
    and private.has_permission_somewhere(private.avatar_tenant(name), 'employees.view'));
drop policy "employees.edit uploads avatars" on storage.objects;
create policy "employees.edit uploads avatars" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars'
    and private.has_permission_somewhere(private.avatar_tenant(name), 'employees.edit'));

------------------------------------------------------------------------------
-- Card functions: same bodies, checked per card
------------------------------------------------------------------------------

create or replace function private.payroll_tenant(p_employee_id uuid, p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.tenant_id
  from public.employees e
  join public.tenants t on t.id = e.tenant_id
  where e.id = p_employee_id
    and t.payroll_data_enabled
    and private.can_on_employee(e.id, p_key)
$$;

create or replace function public.employee_payroll(p_employee_id uuid)
returns table (enabled boolean, national_id_masked text, iban_masked text, bank_code text,
  salary_valid_from date, salary_pay_type text, salary_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  tid uuid;
  nid text;
  ib text;
begin
  select tn.* into t from public.employees e join public.tenants tn on tn.id = e.tenant_id
  where e.id = p_employee_id;
  if t.id is null or not private.can_on_employee(p_employee_id, 'employees.payroll.view') then
    return;
  end if;
  if not t.payroll_data_enabled then
    return query select false, null::text, null::text, null::text, null::date, null::text, 0;
    return;
  end if;
  tid := t.id;
  select private.unseal(tid, s.national_id), private.unseal(tid, s.iban) into nid, ib
  from private.employee_secure s where s.employee_id = p_employee_id;
  return query
  select true,
    case when nid is not null then '***-***-**' || right(nid, 2) end,
    case when ib is not null then 'TR** **** **** **** **** ' || right(ib, 4) end,
    case when ib is not null then substr(ib, 5, 5) end,
    (select s.valid_from from private.employee_salaries s where s.employee_id = p_employee_id
      and s.valid_from <= current_date order by s.valid_from desc limit 1),
    (select s.pay_type from private.employee_salaries s where s.employee_id = p_employee_id
      and s.valid_from <= current_date order by s.valid_from desc limit 1),
    (select count(*)::int from private.employee_salaries s where s.employee_id = p_employee_id);
end
$$;

create or replace function public.employee_account(p_employee_id uuid)
returns table (has_account boolean, password_set boolean, code_expires_at timestamptz,
  notified_at timestamptz, notify_error text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id is not null, e.user_id is not null and c.user_id is null,
    c.expires_at, c.notified_at, c.notify_error
  from public.employees e
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.view')
$$;

create or replace function private.special_tenant(p_employee_id uuid, p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.tenant_id
  from public.employees e
  join public.tenants t on t.id = e.tenant_id
  where e.id = p_employee_id
    and t.special_data_enabled
    and private.can_on_employee(e.id, p_key)
    and exists (select 1 from public.employee_consents c
      where c.employee_id = e.id and c.kind = 'special_data' and c.withdrawn_at is null)
$$;

create or replace function public.employee_special(p_employee_id uuid)
returns table (enabled boolean, consent jsonb, disability text, disability_rate int, blood_group text,
  health_check_date date)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  c jsonb;
  s private.employee_special;
begin
  select tn.* into t from public.employees e join public.tenants tn on tn.id = e.tenant_id
  where e.id = p_employee_id;
  if t.id is null or not private.can_on_employee(p_employee_id, 'employees.special.view') then
    return;
  end if;
  if not t.special_data_enabled then
    return query select false, null::jsonb, null::text, null::int, null::text, null::date;
    return;
  end if;
  select jsonb_build_object('source', ec.source, 'version', ec.version, 'given_at', ec.given_at) into c
  from public.employee_consents ec
  where ec.employee_id = p_employee_id and ec.kind = 'special_data' and ec.withdrawn_at is null;
  if c is null then
    return query select true, null::jsonb, null::text, null::int, null::text, null::date;
    return;
  end if;
  select * into s from private.employee_special es where es.employee_id = p_employee_id;
  if s.employee_id is not null then
    perform private.audit_payroll(t.id, 'reveal', 'employee_special', p_employee_id, array['special']);
  end if;
  return query select true, c, private.unseal(t.id, s.disability),
    private.unseal(t.id, s.disability_rate)::int, private.unseal(t.id, s.blood_group),
    private.unseal(t.id, s.health_check_date)::date;
end
$$;

create or replace function public.record_paper_consent(p_employee_id uuid, p_version text, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := (select e.tenant_id from public.employees e where e.id = p_employee_id);
begin
  if tid is null or not private.can_on_employee(p_employee_id, 'employees.special.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.record_consent(p_employee_id, tid, p_version, 'paper', p_signed_on::timestamptz);
end
$$;

create or replace function public.withdraw_employee_consent(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := (select e.tenant_id from public.employees e where e.id = p_employee_id);
begin
  if tid is null or not private.can_on_employee(p_employee_id, 'employees.special.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.withdraw_consent(p_employee_id, tid);
end
$$;

drop policy "employees.edit replaces avatars" on storage.objects;
create policy "employees.edit replaces avatars" on storage.objects for update to authenticated
  using (bucket_id = 'avatars'
    and private.has_permission_somewhere(private.avatar_tenant(name), 'employees.edit'))
  with check (bucket_id = 'avatars'
    and private.has_permission_somewhere(private.avatar_tenant(name), 'employees.edit'));
drop policy "employees.edit removes avatars" on storage.objects;
create policy "employees.edit removes avatars" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars'
    and private.has_permission_somewhere(private.avatar_tenant(name), 'employees.edit'));

