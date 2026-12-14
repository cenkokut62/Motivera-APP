-- Personnel card, core (PR 2.1a, doc §6, decisions 2026-12-15):
-- * employees: identity, organization and employment fields everyone with employees.view reads.
-- * employee_personal: contact and personal fields behind employees.personal.view (field-level permission
--   by table: RLS filters rows, so each sensitivity tier is its own table).
-- * Department, team and organization come from the position; location comes from the position unless the
--   person has their own. The line manager is the single active holder of the parent position, or the
--   person's direct manager when one is set; otherwise the manager is ambiguous (employee_managers view).
-- * Employees are never deleted from the panel: they leave (status 'left'). Retention after leaving is a
--   tenant setting (default 10 years; the minimum is a question for the KVKK lawyer).
-- * The audit log records which columns changed, never personal values.
-- TCKN, IBAN, salary, dated history, custom fields and the mobile account come in later PRs.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.view', 'employees'),
  ('employees.create', 'employees'),
  ('employees.edit', 'employees'),
  ('employees.personal.view', 'employees'),
  ('employees.personal.edit', 'employees');
-- sync:permissions:end

update public.role_templates
set permission_keys = permission_keys || array['employees.view', 'employees.create', 'employees.edit',
  'employees.personal.view', 'employees.personal.edit']
where name = 'İK';

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  organization_id uuid not null,
  position_id uuid not null,
  -- null: the position's location.
  location_id uuid,
  -- null: derived from the position chain.
  manager_employee_id uuid,
  deputy_employee_id uuid,
  employee_no text not null check (length(btrim(employee_no)) between 1 and 50),
  first_name text not null check (length(btrim(first_name)) between 1 and 100),
  last_name text not null check (length(btrim(last_name)) between 1 and 100),
  title text check (length(btrim(title)) between 1 and 100),
  work_email text check (work_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(work_email) <= 254),
  extension text check (length(btrim(extension)) between 1 and 20),
  hire_date date not null,
  group_seniority_date date,
  contract_type text not null
    check (contract_type in ('indefinite', 'fixed_term', 'part_time', 'intern', 'consultant')),
  contract_end_date date,
  probation_end_date date,
  work_mode text check (work_mode in ('office', 'hybrid', 'remote', 'field')),
  status text not null default 'active'
    check (status in ('active', 'on_leave', 'suspended', 'leaving', 'left')),
  leave_date date,
  -- SGK exit code (two digits); the list lives in packages/shared.
  leave_reason text check (leave_reason ~ '^[0-9]{2}$'),
  -- Storage path in the avatars bucket: {tenant_id}/{employee_id}.webp
  avatar_path text check (avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg|png)$'),
  created_at timestamptz not null default now(),
  unique (tenant_id, employee_no),
  unique (id, tenant_id),
  foreign key (position_id, tenant_id) references public.positions (id, tenant_id),
  foreign key (location_id, organization_id) references public.locations (id, organization_id),
  foreign key (manager_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (manager_employee_id),
  foreign key (deputy_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (deputy_employee_id),
  check (manager_employee_id <> id),
  check (deputy_employee_id <> id),
  check (contract_type <> 'fixed_term' or contract_end_date is not null),
  check (contract_end_date >= hire_date),
  check (probation_end_date >= hire_date),
  check (status <> 'left' or (leave_date is not null and leave_reason is not null)),
  check (leave_date >= hire_date)
);

create table public.employee_personal (
  employee_id uuid primary key,
  tenant_id uuid not null,
  -- Login identity on mobile (PR 2.4), E.164.
  mobile_phone text not null check (mobile_phone ~ '^\+[1-9][0-9]{7,14}$'),
  personal_email text check (personal_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(personal_email) <= 254),
  birth_date date check (birth_date >= '1900-01-01'),
  gender text check (gender in ('female', 'male', 'unspecified')),
  -- ISO 3166-1 alpha-2
  nationality text check (nationality ~ '^[A-Z]{2}$'),
  marital_status text check (marital_status in ('single', 'married', 'divorced', 'widowed')),
  children_count smallint check (children_count between 0 and 30),
  address text check (length(btrim(address)) between 1 and 500),
  city text check (length(btrim(city)) between 1 and 100),
  district text check (length(btrim(district)) between 1 and 100),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);

create index employees_tenant_idx on public.employees (tenant_id);
create index employees_position_idx on public.employees (position_id, tenant_id);
create index employees_location_idx on public.employees (location_id, organization_id);
create index employees_manager_idx on public.employees (manager_employee_id, tenant_id);
create index employees_deputy_idx on public.employees (deputy_employee_id, tenant_id);
create index employee_personal_tenant_idx on public.employee_personal (tenant_id);
create unique index employee_personal_phone_idx on public.employee_personal (tenant_id, mobile_phone);

alter table public.tenants add column employee_retention_years smallint not null default 10
  check (employee_retention_years between 1 and 50);
comment on column public.tenants.employee_retention_years is
  'Years personnel data is kept after leaving, then anonymized. Minimum pending the KVKK lawyer.';

------------------------------------------------------------------------------
-- Integrity
------------------------------------------------------------------------------

-- Tenant and organization come from the position (employees) or the employee (personal row).
create function private.inherit_employee_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'employees' then
    select p.tenant_id, p.organization_id into new.tenant_id, new.organization_id
    from public.positions p where p.id = new.position_id;
  else
    select e.tenant_id into new.tenant_id from public.employees e where e.id = new.employee_id;
  end if;
  return new;
end
$$;

create trigger inherit_tenant before insert or update of position_id on public.employees
  for each row execute function private.inherit_employee_tenant();
create trigger inherit_tenant before insert or update of employee_id on public.employee_personal
  for each row execute function private.inherit_employee_tenant();

-- A direct manager cannot be someone who reports to this person.
create function private.check_manager_cycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.manager_employee_id is not null and exists (
    with recursive up as (
      select e.id, e.manager_employee_id from public.employees e where e.id = new.manager_employee_id
      union
      select e.id, e.manager_employee_id from public.employees e join up on e.id = up.manager_employee_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'Çalışan kendisine bağlı birini yönetici seçemez' using errcode = 'P0001';
  end if;
  return new;
end
$$;

create trigger employees_no_manager_cycle before insert or update of manager_employee_id on public.employees
  for each row execute function private.check_manager_cycle();

-- Every employee has a personal row (the mobile phone is required): checked at commit.
create function private.require_employee_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e where e.id = new.id)
    and not exists (select 1 from public.employee_personal p where p.employee_id = new.id)
  then
    raise exception 'Cep telefonu zorunludur' using errcode = '23502';
  end if;
  return null;
end
$$;

create constraint trigger employees_require_personal after insert on public.employees
  deferrable initially deferred
  for each row execute function private.require_employee_personal();

-- The audit log keeps who changed which columns of a personnel row, never the values (KVKK).
create function private.write_audit_log_redacted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_any jsonb := to_jsonb(coalesce(new, old));
  changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(n.key order by n.key) into changed
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from to_jsonb(old) -> n.key;
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, old_data, new_data)
  values (
    (select t.id from public.tenants t where t.id = (row_any ->> 'tenant_id')::uuid),
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(row_any ->> 'id', row_any ->> 'employee_id'),
    null,
    case when changed is not null then jsonb_build_object('changed', changed) end
  );
  return null;
end
$$;

revoke all on function private.inherit_employee_tenant(), private.check_manager_cycle(),
  private.require_employee_personal(), private.write_audit_log_redacted() from public, anon, authenticated;

------------------------------------------------------------------------------
-- Creating an employee writes both rows in one transaction (the panel cannot open one itself).
-- Security invoker: grants and RLS of the caller apply.
------------------------------------------------------------------------------
create function public.create_employee(p_employee jsonb, p_personal jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into public.employees (position_id, location_id, manager_employee_id, deputy_employee_id,
    employee_no, first_name, last_name, title, work_email, extension, hire_date, group_seniority_date,
    contract_type, contract_end_date, probation_end_date, work_mode, status)
  select e.position_id, e.location_id, e.manager_employee_id, e.deputy_employee_id,
    btrim(e.employee_no), btrim(e.first_name), btrim(e.last_name), e.title, e.work_email, e.extension,
    e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
    e.work_mode, coalesce(e.status, 'active')
  from jsonb_populate_record(null::public.employees, p_employee) e
  returning id into new_id;

  insert into public.employee_personal (employee_id, mobile_phone, personal_email, birth_date, gender,
    nationality, marital_status, children_count, address, city, district)
  select new_id, p.mobile_phone, p.personal_email, p.birth_date, p.gender, p.nationality,
    p.marital_status, p.children_count, p.address, p.city, p.district
  from jsonb_populate_record(null::public.employee_personal, p_personal) p;

  return new_id;
end
$$;

revoke all on function public.create_employee(jsonb, jsonb) from public, anon;
grant execute on function public.create_employee(jsonb, jsonb) to authenticated;

------------------------------------------------------------------------------
-- Line manager: the direct manager when set, else the single active holder of the parent position.
-- source: direct | position | top (no parent position) | ambiguous (parent position has 0 or 2+ holders)
------------------------------------------------------------------------------
create view public.employee_managers with (security_invoker = true) as
select
  e.id as employee_id,
  e.tenant_id,
  coalesce(e.manager_employee_id, case when h.n = 1 then h.ids[1] end) as manager_employee_id,
  case
    when e.manager_employee_id is not null then 'direct'
    when p.parent_position_id is null then 'top'
    when h.n = 1 then 'position'
    else 'ambiguous'
  end as source,
  coalesce(e.location_id, p.location_id) as location_id
from public.employees e
join public.positions p on p.id = e.position_id
left join lateral (
  select count(*) as n, array_agg(x.id order by x.id) as ids
  from public.employees x
  where x.position_id = p.parent_position_id and x.status <> 'left'
) h on true;

------------------------------------------------------------------------------
-- Avatars: private bucket, {tenant_id}/{employee_id}.<ext>, images up to 1 MB (resized in the browser:
-- image transformations are not on the free plan).
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/webp', 'image/jpeg', 'image/png']);

-- Tenant of an avatar object; null for any other path shape.
create function private.avatar_tenant(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(webp|jpg|png)$'
    then split_part(p_name, '/', 1)::uuid end
$$;

grant execute on function private.avatar_tenant(text) to authenticated;

create policy "employees.view reads avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.has_permission(private.avatar_tenant(name), 'employees.view'));
create policy "employees.edit uploads avatars" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.has_permission(private.avatar_tenant(name), 'employees.edit'));
create policy "employees.edit replaces avatars" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and private.has_permission(private.avatar_tenant(name), 'employees.edit'))
  with check (bucket_id = 'avatars' and private.has_permission(private.avatar_tenant(name), 'employees.edit'));
create policy "employees.edit removes avatars" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.has_permission(private.avatar_tenant(name), 'employees.edit'));

------------------------------------------------------------------------------
-- Audit, realtime, grants, RLS
------------------------------------------------------------------------------
create trigger audit_employees after insert or update or delete on public.employees
  for each row execute function private.write_audit_log_redacted();
create trigger audit_employee_personal after insert or update or delete on public.employee_personal
  for each row execute function private.write_audit_log_redacted();

create trigger notify_access_change after insert or update or delete on public.employees
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.employee_personal
  for each row execute function private.notify_access_change();

alter table public.employees enable row level security;
alter table public.employee_personal enable row level security;

grant all on public.employees, public.employee_personal to service_role;
grant select on public.employee_managers to authenticated, service_role;
-- No delete: people leave (status), they are not removed.
grant select, insert on public.employees, public.employee_personal to authenticated;
grant update (position_id, location_id, manager_employee_id, deputy_employee_id, employee_no, first_name,
  last_name, title, work_email, extension, hire_date, group_seniority_date, contract_type, contract_end_date,
  probation_end_date, work_mode, status, leave_date, leave_reason, avatar_path)
  on public.employees to authenticated;
grant update (mobile_phone, personal_email, birth_date, gender, nationality, marital_status, children_count,
  address, city, district) on public.employee_personal to authenticated;
grant update (employee_retention_years) on public.tenants to authenticated;

create policy "employees.view reads employees" on public.employees for select to authenticated
  using (private.has_permission(tenant_id, 'employees.view'));
create policy "employees.create adds employees" on public.employees for insert to authenticated
  with check (private.has_permission(tenant_id, 'employees.create'));
create policy "employees.edit changes employees" on public.employees for update to authenticated
  using (private.has_permission(tenant_id, 'employees.edit'))
  with check (private.has_permission(tenant_id, 'employees.edit'));

create policy "employees.personal.view reads personal" on public.employee_personal for select to authenticated
  using (private.has_permission(tenant_id, 'employees.personal.view'));
create policy "employees.create adds personal" on public.employee_personal for insert to authenticated
  with check (private.has_permission(tenant_id, 'employees.create'));
create policy "employees.personal.edit changes personal" on public.employee_personal for update to authenticated
  using (private.has_permission(tenant_id, 'employees.personal.edit'))
  with check (private.has_permission(tenant_id, 'employees.personal.edit'));
