-- PR 2.2b-2: tenant custom fields on the personnel card (doc §6 "Özel alanlar", decision 2026-12-15).
-- * public.custom_fields: the tenant's field definitions. Members read them; employees.fields.manage
--   changes them (new key, default HR role).
-- * Values live in employees.custom (work data: employees.view/edit) or employee_personal.custom
--   (personal data: employees.personal.view/edit), chosen per field when it is created. Role scopes
--   apply through the existing policies of those tables.
-- * A trigger checks every value against its definition; deleting a field or dropping a choice
--   removes the values that no longer fit.
-- * organization_id / department_id narrow where the field is shown on the card (not a permission).
-- The file type comes with the documents module (decision 2026-12-15).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.fields.manage', 'employees');
-- sync:permissions:end

update public.role_templates
set permission_keys = permission_keys || array['employees.fields.manage']
where name = 'İK';

-- A department in a custom field must be the tenant's own.
alter table public.departments add constraint departments_id_tenant_key unique (id, tenant_id);

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 100),
  kind text not null check (kind in ('text', 'number', 'date', 'select', 'multi', 'boolean', 'person')),
  -- Choices of select and multi, in display order.
  options text[] check (
    (kind in ('select', 'multi')) = (options is not null)
    and (options is null or cardinality(options) between 1 and 100)
  ),
  -- true: stored with personal data (employee_personal), false: work data (employees).
  personal boolean not null default false,
  organization_id uuid,
  department_id uuid,
  -- "Listede kullanılabilir": a column on the personnel list.
  listable boolean not null default true,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, label),
  unique (id, tenant_id),
  foreign key (organization_id, tenant_id) references public.organizations (id, tenant_id)
    on delete set null (organization_id),
  foreign key (department_id, tenant_id) references public.departments (id, tenant_id)
    on delete set null (department_id)
);
create index custom_fields_tenant_idx on public.custom_fields (tenant_id, position);
create index custom_fields_organization_idx on public.custom_fields (organization_id, tenant_id);
create index custom_fields_department_idx on public.custom_fields (department_id, tenant_id);

alter table public.employees
  add column custom jsonb not null default '{}' check (jsonb_typeof(custom) = 'object');
alter table public.employee_personal
  add column custom jsonb not null default '{}' check (jsonb_typeof(custom) = 'object');

------------------------------------------------------------------------------
-- Values must match their definition (key = custom_fields.id)
------------------------------------------------------------------------------
create function private.check_custom_values()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  f public.custom_fields;
  ok boolean;
begin
  -- Empty values are not stored.
  new.custom := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(new.custom) e
    where e.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb)), '{}');
  for k, v in select e.key, e.value from jsonb_each(new.custom) e loop
    select * into f from public.custom_fields c
    where c.id::text = k and c.tenant_id = new.tenant_id
      and c.personal = (tg_table_name = 'employee_personal');
    if f.id is null then
      raise exception 'unknown custom field' using errcode = '23514';
    end if;
    -- A CASE inside IF would end the condition at its first THEN (PL/pgSQL), so assign first.
    ok := case f.kind
      when 'text' then jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 500
      when 'number' then jsonb_typeof(v) = 'number'
      when 'date' then jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
      when 'boolean' then jsonb_typeof(v) = 'boolean'
      when 'select' then jsonb_typeof(v) = 'string' and (v #>> '{}') = any (f.options)
      when 'multi' then jsonb_typeof(v) = 'array'
        and (select bool_and(jsonb_typeof(x) = 'string' and (x #>> '{}') = any (f.options))
          from jsonb_array_elements(v) x)
      when 'person' then jsonb_typeof(v) = 'string' and exists (select 1 from public.employees e
        where e.id::text = (v #>> '{}') and e.tenant_id = new.tenant_id)
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'invalid custom value' using errcode = '23514';
    end if;
  end loop;
  return new;
end
$$;

-- Named to run after the inherit_tenant triggers (alphabetical), which fill tenant_id on insert.
create trigger validate_custom before insert or update of custom on public.employees
  for each row execute function private.check_custom_values();
create trigger validate_custom before insert or update of custom on public.employee_personal
  for each row execute function private.check_custom_values();

-- A deleted field, or a dropped choice, takes its values off the cards.
create function private.prune_custom_values()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text := old.id::text;
begin
  if tg_op = 'DELETE' then
    update public.employees set custom = custom - k where tenant_id = old.tenant_id and custom ? k;
    update public.employee_personal set custom = custom - k where tenant_id = old.tenant_id and custom ? k;
    return old;
  end if;
  if new.options is distinct from old.options then
    update public.employees set custom = case
        when jsonb_typeof(custom -> k) = 'array' then jsonb_set(custom, array[k], coalesce(
          (select jsonb_agg(x) from jsonb_array_elements(custom -> k) x where (x #>> '{}') = any (new.options)),
          '[]'))
        when (custom ->> k) = any (new.options) then custom
        else custom - k end
    where tenant_id = old.tenant_id and custom ? k;
    update public.employee_personal set custom = case
        when jsonb_typeof(custom -> k) = 'array' then jsonb_set(custom, array[k], coalesce(
          (select jsonb_agg(x) from jsonb_array_elements(custom -> k) x where (x #>> '{}') = any (new.options)),
          '[]'))
        when (custom ->> k) = any (new.options) then custom
        else custom - k end
    where tenant_id = old.tenant_id and custom ? k;
  end if;
  return new;
end
$$;

create trigger prune_custom after update of options or delete on public.custom_fields
  for each row execute function private.prune_custom_values();

revoke all on function private.check_custom_values(), private.prune_custom_values()
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- New cards carry custom values (same function, plus custom)
------------------------------------------------------------------------------
create or replace function public.create_employee(p_employee jsonb, p_personal jsonb)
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
    contract_type, contract_end_date, probation_end_date, work_mode, status, driving_licences,
    licence_expiry_date, osh_training_date, education_level, salary_band_id, cost_center_id, custom)
  select e.position_id, e.location_id, e.manager_employee_id, e.deputy_employee_id,
    btrim(e.employee_no), btrim(e.first_name), btrim(e.last_name), e.title, e.work_email, e.extension,
    e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
    e.work_mode, coalesce(e.status, 'active'), e.driving_licences, e.licence_expiry_date,
    e.osh_training_date, e.education_level, e.salary_band_id, e.cost_center_id, coalesce(e.custom, '{}')
  from jsonb_populate_record(null::public.employees, p_employee) e
  returning id into new_id;

  insert into public.employee_personal (employee_id, mobile_phone, personal_email, birth_date, gender,
    nationality, marital_status, children_count, address, city, district, sgk_no, retired,
    military_status, school, emergency_name, emergency_relation, emergency_phone, custom)
  select new_id, p.mobile_phone, p.personal_email, p.birth_date, p.gender, p.nationality,
    p.marital_status, p.children_count, p.address, p.city, p.district, p.sgk_no, p.retired,
    p.military_status, p.school, p.emergency_name, p.emergency_relation, p.emergency_phone,
    coalesce(p.custom, '{}')
  from jsonb_populate_record(null::public.employee_personal, p_personal) p;

  return new_id;
end
$$;

------------------------------------------------------------------------------
-- Audit, realtime, grants, RLS
------------------------------------------------------------------------------
create trigger audit_custom_fields after insert or update or delete on public.custom_fields
  for each row execute function private.write_audit_log();
create trigger notify_access_change after insert or update or delete on public.custom_fields
  for each row execute function private.notify_access_change();

alter table public.custom_fields enable row level security;
grant all on public.custom_fields to service_role;
grant select, insert, delete on public.custom_fields to authenticated;
-- Kind and storage (personal) are fixed once values exist; the rest may change.
grant update (label, options, organization_id, department_id, listable, position)
  on public.custom_fields to authenticated;
grant insert (custom), update (custom) on public.employees to authenticated;
grant update (custom) on public.employee_personal to authenticated;

create policy "members read custom fields" on public.custom_fields for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "employees.fields.manage adds custom fields" on public.custom_fields for insert
  to authenticated with check (private.has_permission(tenant_id, 'employees.fields.manage'));
create policy "employees.fields.manage changes custom fields" on public.custom_fields for update
  to authenticated using (private.has_permission(tenant_id, 'employees.fields.manage'))
  with check (private.has_permission(tenant_id, 'employees.fields.manage'));
create policy "employees.fields.manage deletes custom fields" on public.custom_fields for delete
  to authenticated using (private.has_permission(tenant_id, 'employees.fields.manage'));
