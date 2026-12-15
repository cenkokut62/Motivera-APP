-- PR 2.2b-1: remaining standard sections of the personnel card (docs/referans/personel-karti-alanlari.csv).
-- * Lists the tenant defines: salary bands and cost centers. Members read them; org.edit changes them.
-- * employees (work data, employees.view/edit): driving licences, licence expiry, OSH training,
--   education level, salary band, cost center.
-- * employee_personal (employees.personal.view/edit): SGK no, retired, military service, school,
--   emergency contact (third-person data, KVKK note in doc §17).
-- * employee_languages, employee_certificates: rows per employee, same rules as the card (role scopes).
-- Deferred (decision 2026-12-15): discipline records, work calendar, certificate files, employee self-edit.

------------------------------------------------------------------------------
-- Tenant lists
------------------------------------------------------------------------------
create table public.salary_bands (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  unique (tenant_id, name),
  unique (id, tenant_id)
);
create table public.cost_centers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Accounting code and name in one text, e.g. "770.01 Satış".
  name text not null check (length(btrim(name)) between 1 and 100),
  unique (tenant_id, name),
  unique (id, tenant_id)
);

------------------------------------------------------------------------------
-- New card columns
------------------------------------------------------------------------------
alter table public.employees
  add column driving_licences text[] check (driving_licences <@ array['M', 'A1', 'A2', 'A', 'B1', 'B',
    'BE', 'C1', 'C1E', 'C', 'CE', 'D1', 'D1E', 'D', 'DE', 'F', 'G']),
  add column licence_expiry_date date,
  add column osh_training_date date,
  add column education_level text check (education_level in ('primary', 'secondary', 'high_school',
    'associate', 'bachelor', 'master', 'doctorate')),
  add column salary_band_id uuid,
  add column cost_center_id uuid,
  add foreign key (salary_band_id, tenant_id) references public.salary_bands (id, tenant_id)
    on delete set null (salary_band_id),
  add foreign key (cost_center_id, tenant_id) references public.cost_centers (id, tenant_id)
    on delete set null (cost_center_id);
create index employees_salary_band_idx on public.employees (salary_band_id, tenant_id);
create index employees_cost_center_idx on public.employees (cost_center_id, tenant_id);

alter table public.employee_personal
  add column sgk_no text check (sgk_no ~ '^[0-9]{1,26}$'),
  add column retired boolean,
  add column military_status text check (military_status in ('done', 'exempt', 'postponed',
    'not_applicable')),
  add column school text check (length(btrim(school)) between 1 and 200),
  add column emergency_name text check (length(btrim(emergency_name)) between 1 and 200),
  add column emergency_relation text check (emergency_relation in ('spouse', 'parent', 'child',
    'sibling', 'relative', 'friend', 'other')),
  add column emergency_phone text check (emergency_phone ~ '^\+[1-9][0-9]{7,14}$');

------------------------------------------------------------------------------
-- Languages and certificates
------------------------------------------------------------------------------
create table public.employee_languages (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  tenant_id uuid not null,
  -- ISO 639-1
  language text not null check (language ~ '^[a-z]{2}$'),
  level text not null check (level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'native')),
  unique (employee_id, language),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create table public.employee_certificates (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  tenant_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  issuer text check (length(btrim(issuer)) between 1 and 200),
  expires_on date,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_languages_tenant_idx on public.employee_languages (tenant_id);
create index employee_languages_employee_idx on public.employee_languages (employee_id, tenant_id);
create index employee_certificates_tenant_idx on public.employee_certificates (tenant_id);
create index employee_certificates_employee_idx on public.employee_certificates (employee_id, tenant_id);

create trigger inherit_tenant before insert or update of employee_id on public.employee_languages
  for each row execute function private.inherit_employee_tenant();
create trigger inherit_tenant before insert or update of employee_id on public.employee_certificates
  for each row execute function private.inherit_employee_tenant();

------------------------------------------------------------------------------
-- New cards carry the new columns (same function, longer column lists)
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
    licence_expiry_date, osh_training_date, education_level, salary_band_id, cost_center_id)
  select e.position_id, e.location_id, e.manager_employee_id, e.deputy_employee_id,
    btrim(e.employee_no), btrim(e.first_name), btrim(e.last_name), e.title, e.work_email, e.extension,
    e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
    e.work_mode, coalesce(e.status, 'active'), e.driving_licences, e.licence_expiry_date,
    e.osh_training_date, e.education_level, e.salary_band_id, e.cost_center_id
  from jsonb_populate_record(null::public.employees, p_employee) e
  returning id into new_id;

  insert into public.employee_personal (employee_id, mobile_phone, personal_email, birth_date, gender,
    nationality, marital_status, children_count, address, city, district, sgk_no, retired,
    military_status, school, emergency_name, emergency_relation, emergency_phone)
  select new_id, p.mobile_phone, p.personal_email, p.birth_date, p.gender, p.nationality,
    p.marital_status, p.children_count, p.address, p.city, p.district, p.sgk_no, p.retired,
    p.military_status, p.school, p.emergency_name, p.emergency_relation, p.emergency_phone
  from jsonb_populate_record(null::public.employee_personal, p_personal) p;

  return new_id;
end
$$;

------------------------------------------------------------------------------
-- Audit, realtime, grants, RLS
------------------------------------------------------------------------------
create trigger audit_employee_languages after insert or update or delete on public.employee_languages
  for each row execute function private.write_audit_log_redacted();
create trigger audit_employee_certificates after insert or update or delete on public.employee_certificates
  for each row execute function private.write_audit_log_redacted();
create trigger notify_access_change after insert or update or delete on public.salary_bands
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.cost_centers
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.employee_languages
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.employee_certificates
  for each row execute function private.notify_access_change();

alter table public.salary_bands enable row level security;
alter table public.cost_centers enable row level security;
alter table public.employee_languages enable row level security;
alter table public.employee_certificates enable row level security;

grant all on public.salary_bands, public.cost_centers, public.employee_languages,
  public.employee_certificates to service_role;
grant select, insert, delete on public.salary_bands, public.cost_centers, public.employee_languages,
  public.employee_certificates to authenticated;
grant update (name) on public.salary_bands, public.cost_centers to authenticated;
grant update (level) on public.employee_languages to authenticated;
grant update (name, issuer, expires_on) on public.employee_certificates to authenticated;
-- employees has column-level INSERT (identity_link): the new columns join it.
grant insert (driving_licences, licence_expiry_date, osh_training_date, education_level, salary_band_id,
  cost_center_id) on public.employees to authenticated;
grant update (driving_licences, licence_expiry_date, osh_training_date, education_level, salary_band_id,
  cost_center_id) on public.employees to authenticated;
grant update (sgk_no, retired, military_status, school, emergency_name, emergency_relation,
  emergency_phone) on public.employee_personal to authenticated;

create policy "members read salary bands" on public.salary_bands for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds salary bands" on public.salary_bands for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes salary bands" on public.salary_bands for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes salary bands" on public.salary_bands for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

create policy "members read cost centers" on public.cost_centers for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds cost centers" on public.cost_centers for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes cost centers" on public.cost_centers for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes cost centers" on public.cost_centers for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

-- Insert checks the target card itself: tenant_id is filled by the trigger from employee_id.
create policy "employees.view reads languages" on public.employee_languages for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.view'));
create policy "employees.edit adds languages" on public.employee_languages for insert to authenticated
  with check (private.can_on_employee(employee_id, 'employees.edit'));
create policy "employees.edit changes languages" on public.employee_languages for update to authenticated
  using (private.can_on_employee(employee_id, 'employees.edit'))
  with check (private.can_on_employee(employee_id, 'employees.edit'));
create policy "employees.edit deletes languages" on public.employee_languages for delete to authenticated
  using (private.can_on_employee(employee_id, 'employees.edit'));

create policy "employees.view reads certificates" on public.employee_certificates for select
  to authenticated using (private.can_on_employee(employee_id, 'employees.view'));
create policy "employees.edit adds certificates" on public.employee_certificates for insert
  to authenticated with check (private.can_on_employee(employee_id, 'employees.edit'));
create policy "employees.edit changes certificates" on public.employee_certificates for update
  to authenticated using (private.can_on_employee(employee_id, 'employees.edit'))
  with check (private.can_on_employee(employee_id, 'employees.edit'));
create policy "employees.edit deletes certificates" on public.employee_certificates for delete
  to authenticated using (private.can_on_employee(employee_id, 'employees.edit'));
