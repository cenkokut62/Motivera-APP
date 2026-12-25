-- Cards of people who left longer ago than the firm's retention period: listed, and anonymised only when the
-- owner confirms. Nothing is deleted on its own.
alter table public.employees add column anonymized_at timestamptz;

create function private.owns_firm(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- has_permission carries the second factor and lock checks.
  select private.has_permission(p_tenant_id, 'employees.edit')
    and exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid()))
$$;

create function private.retention_due(p_tenant_id uuid)
returns table (id uuid, employee_no text, full_name text, leave_date date, due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.owns_firm(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.employee_no, e.first_name || ' ' || e.last_name, e.leave_date,
    (e.leave_date + make_interval(years => t.employee_retention_years))::date
  from public.employees e join public.tenants t on t.id = e.tenant_id
  where e.tenant_id = p_tenant_id and e.status = 'left' and e.anonymized_at is null
    and e.leave_date + make_interval(years => t.employee_retention_years) <= current_date
  order by e.leave_date;
end
$$;

create function private.anonymize_employee(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.employees;
  r record;
begin
  select * into e from public.employees where id = p_id for update;
  if e.id is null or not private.owns_firm(e.tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from private.retention_due(e.tenant_id) d where d.id = p_id) then
    raise exception 'Bu kartın saklama süresi dolmamış' using errcode = '22023';
  end if;
  if exists (select 1 from public.tenants t where t.id = e.tenant_id and t.owner_user_id = e.user_id) then
    raise exception 'Firma sahibinin kartı anonimleştirilemez' using errcode = '22023';
  end if;

  -- Their own requests hold the form values and have no cascade.
  delete from public.flow_runs where subject_employee_id = p_id;

  -- Every table pointing at the card, so a new one is covered without a change here. Decisions on other people's
  -- requests stay: they point at a card that no longer names anyone.
  for r in
    select c.conrelid::regclass as tbl, a.attname as col, c.confdeltype as rule
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.employees'::regclass
      and c.conrelid not in ('public.flow_approvals'::regclass, 'public.flow_runs'::regclass)
  loop
    if r.rule = 'c' then
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_id;
    else
      execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using p_id;
    end if;
  end loop;

  update public.employees set
    first_name = 'Anonim', last_name = 'Çalışan', employee_no = 'anonim-' || left(replace(p_id::text, '-', ''), 12),
    title = null, work_email = null, extension = null, avatar_path = null, user_id = null, custom = '{}',
    driving_licences = null, licence_expiry_date = null, osh_training_date = null, education_level = null,
    anonymized_at = now()
  where id = p_id;

  -- The account goes only when nothing else uses it.
  if e.user_id is not null
    and not exists (select 1 from public.employees o where o.user_id = e.user_id)
    and not exists (select 1 from public.tenants t where t.owner_user_id = e.user_id)
    and not exists (select 1 from public.hq_staff h where h.user_id = e.user_id)
  then
    delete from public.tenant_members m where m.tenant_id = e.tenant_id and m.user_id = e.user_id;
    if not exists (select 1 from public.tenant_members m where m.user_id = e.user_id) then
      delete from auth.users u where u.id = e.user_id;
    end if;
  end if;
end
$$;

-- Files left behind by anonymised cards; the owner's browser removes them, a failed run is repeated.
create function private.is_anonymized_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    where e.anonymized_at is not null and private.owns_firm(e.tenant_id)
      and (p_name like e.tenant_id || '/' || e.id || '/%' or p_name like e.tenant_id || '/' || e.id || '.%'))
$$;

create function private.anonymized_employee_files(p_tenant_id uuid)
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.owns_firm(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('avatars', 'documents', 'request-files') and o.name like p_tenant_id || '/%'
    and private.is_anonymized_file(o.name);
end
$$;

create policy anonymized_files_read on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'documents', 'request-files') and private.is_anonymized_file(name));
create policy anonymized_files_remove on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'documents', 'request-files') and private.is_anonymized_file(name));

create function public.retention_due(p_tenant_id uuid)
returns table (id uuid, employee_no text, full_name text, leave_date date, due_on date)
language sql security invoker set search_path = ''
as $$ select * from private.retention_due(p_tenant_id) $$;

create function public.anonymize_employee(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.anonymize_employee(p_id) $$;

create function public.anonymized_employee_files(p_tenant_id uuid)
returns table (bucket_id text, name text)
language sql security invoker set search_path = ''
as $$ select * from private.anonymized_employee_files(p_tenant_id) $$;

revoke all on function private.owns_firm(uuid), private.retention_due(uuid), public.retention_due(uuid),
  private.anonymize_employee(uuid), public.anonymize_employee(uuid), private.is_anonymized_file(text),
  private.anonymized_employee_files(uuid), public.anonymized_employee_files(uuid) from public, anon;
grant execute on function private.owns_firm(uuid), private.retention_due(uuid), public.retention_due(uuid),
  private.anonymize_employee(uuid), public.anonymize_employee(uuid), private.is_anonymized_file(text),
  private.anonymized_employee_files(uuid), public.anonymized_employee_files(uuid) to authenticated;
