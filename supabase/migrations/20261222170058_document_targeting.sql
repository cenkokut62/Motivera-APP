-- Company documents, targeting (doc §10): the whole firm, chosen departments, chosen locations or chosen people.
-- * company_documents.audience + public.document_targets. Membership is read live: whoever moves into a chosen
--   department or location sees the document, whoever leaves it stops seeing it. A target that is deleted falls away;
--   a document left without targets is seen by managers only.
-- * Everything that counted "every active person" now counts the audience: library, confirmation, report, reminders,
--   overview, checklists. The file itself too: storage opens it only for managers and the audience.
-- * Changing the audience notifies people who are new to it and removes the notice of people who left it.
-- * The new RPC parameters have defaults, so an open panel tab keeps working; update without p_audience keeps the audience.

alter table public.company_documents add column audience text not null default 'all'
  check (audience in ('all', 'departments', 'locations', 'employees'));

create table public.document_targets (
  document_id uuid not null,
  tenant_id uuid not null,
  department_id uuid references public.departments (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  employee_id uuid,
  foreign key (document_id, tenant_id) references public.company_documents (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check (num_nonnulls(department_id, location_id, employee_id) = 1)
);
create unique index document_targets_one on public.document_targets (document_id, department_id, location_id, employee_id)
  nulls not distinct;
create index document_targets_document on public.document_targets (document_id, tenant_id);
create index document_targets_tenant on public.document_targets (tenant_id);
create index document_targets_department on public.document_targets (department_id);
create index document_targets_location on public.document_targets (location_id);
create index document_targets_employee on public.document_targets (employee_id, tenant_id);
alter table public.document_targets enable row level security;
revoke all on public.document_targets from anon, authenticated;
grant all on public.document_targets to service_role;
grant select on public.document_targets to authenticated;
create policy document_targets_manager_read on public.document_targets for select to authenticated
  using (private.has_permission(tenant_id, 'documents.manage'));

-- Whether a document with a chosen audience reaches the person. Callers check audience = 'all' first (cheaper).
create function private.document_targets_employee(p_document_id uuid, p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.document_targets t
    join public.employees e on e.id = p_employee_id and e.tenant_id = t.tenant_id
    left join public.positions p on p.id = e.position_id
    where t.document_id = p_document_id
      and (t.employee_id = e.id or t.location_id = e.location_id or t.department_id = p.department_id))
$$;

-- Library file: managers, and people in the audience of the document the file belongs to.
create function private.can_read_library(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(private.library_tenant(p_name), 'documents.manage') or exists (
    select 1
    from public.document_versions v
    join public.company_documents d on d.id = v.document_id
    join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    where v.file_path = p_name and (d.audience = 'all' or private.document_targets_employee(d.id, e.id)))
$$;
alter policy "library reads files" on storage.objects
  using (bucket_id = 'library' and private.can_read_library(name));

-- Replaces the targets; refuses an empty choice and ids of another firm.
create function private.set_document_targets(p_doc public.company_documents, p_targets uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := array(select distinct x from unnest(p_targets) x where x is not null);
  v_found int;
begin
  delete from public.document_targets where document_id = p_doc.id;
  if p_doc.audience = 'all' then
    return;
  end if;
  if cardinality(v_ids) = 0 then
    raise exception 'Kime gösterileceğini seçin' using errcode = '22023';
  end if;
  if p_doc.audience = 'departments' then
    insert into public.document_targets (document_id, tenant_id, department_id)
    select p_doc.id, p_doc.tenant_id, x.id from public.departments x where x.tenant_id = p_doc.tenant_id and x.id = any (v_ids);
  elsif p_doc.audience = 'locations' then
    insert into public.document_targets (document_id, tenant_id, location_id)
    select p_doc.id, p_doc.tenant_id, x.id from public.locations x where x.tenant_id = p_doc.tenant_id and x.id = any (v_ids);
  else
    insert into public.document_targets (document_id, tenant_id, employee_id)
    select p_doc.id, p_doc.tenant_id, x.id from public.employees x where x.tenant_id = p_doc.tenant_id and x.id = any (v_ids);
  end if;
  get diagnostics v_found = row_count;
  if v_found <> cardinality(v_ids) then
    raise exception 'Seçilen bölüm, lokasyon ya da kişi bu firmada yok' using errcode = '22023';
  end if;
end
$$;

-- Notifies the audience about the current version; people already told, or who confirmed, are skipped.
create or replace function private.notify_document(p_doc public.company_documents)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select e.tenant_id, e.id, 'document_ack',
    jsonb_build_object('title', p_doc.title, 'document_id', p_doc.id, 'version', p_doc.current_version)
  from public.employees e
  where e.tenant_id = p_doc.tenant_id and e.status <> 'left' and e.user_id is not null
    and (p_doc.audience = 'all' or private.document_targets_employee(p_doc.id, e.id))
    and not exists (select 1 from public.document_acks k
      where k.document_id = p_doc.id and k.version = p_doc.current_version and k.employee_id = e.id)
    and not exists (select 1 from public.notifications n
      where n.employee_id = e.id and n.kind = 'document_ack' and n.data ->> 'document_id' = p_doc.id::text
        and (n.data ->> 'version')::int = p_doc.current_version)
$$;

drop function public.add_document(uuid, text, text, text, boolean, date, text, text, integer);
drop function private.add_document(uuid, text, text, text, boolean, date, text, text, integer);
drop function public.update_document(uuid, text, text, text, boolean, date);
drop function private.update_document(uuid, text, text, text, boolean, date);
drop function public.list_documents(uuid);
drop function private.list_documents(uuid);

create function private.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer,
  p_audience text, p_targets uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.library_tenant(p_file_path) is distinct from p_tenant_id then
    raise exception 'Dosya yolu geçersiz' using errcode = '22023';
  end if;
  insert into public.company_documents (tenant_id, title, category, description, requires_ack, valid_until, audience)
  values (p_tenant_id, btrim(p_title), nullif(btrim(p_category), ''), nullif(btrim(p_description), ''),
    coalesce(p_requires_ack, false), p_valid_until, coalesce(p_audience, 'all'))
  returning * into d;
  perform private.set_document_targets(d, p_targets);
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes)
  values (d.id, d.tenant_id, 1, p_file_path, p_file_name, p_size);
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.id;
end
$$;

create function private.update_document(p_document_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_audience text, p_targets uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
begin
  select * into d from public.company_documents where id = p_document_id for update;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.company_documents set title = btrim(p_title), category = nullif(btrim(p_category), ''),
    description = nullif(btrim(p_description), ''), requires_ack = coalesce(p_requires_ack, false),
    valid_until = p_valid_until, audience = coalesce(p_audience, audience)
  where id = d.id and status = 'active' returning * into d;
  if d.id is null then
    raise exception 'Arşivdeki evrak düzenlenmez' using errcode = '22023';
  end if;
  if p_audience is not null then
    perform private.set_document_targets(d, p_targets);
    delete from public.notifications n
    where n.tenant_id = d.tenant_id and n.kind in ('document_ack', 'document_reminder')
      and n.data ->> 'document_id' = d.id::text
      and not (d.audience = 'all' or private.document_targets_employee(d.id, n.employee_id));
  end if;
  if d.requires_ack then perform private.notify_document(d); end if;
end
$$;

create or replace function private.ack_document(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  v_emp uuid;
begin
  select * into d from public.company_documents where id = p_document_id and status = 'active';
  select e.id into v_emp from public.employees e
  where d.id is not null and e.tenant_id = d.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id));
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not d.requires_ack then
    raise exception 'Bu evrak için onay istenmiyor' using errcode = '22023';
  end if;
  insert into public.document_acks (document_id, tenant_id, version, employee_id)
  values (d.id, d.tenant_id, d.current_version, v_emp)
  on conflict do nothing;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind in ('document_ack', 'document_reminder') and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create or replace function private.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_active_member_of(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.id, d.title, d.category, d.description, d.requires_ack, d.valid_until, d.current_version, v.file_path,
    v.file_name, v.size_bytes, v.created_at, k.acked_at
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  left join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid())
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and d.status = 'active' and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by (d.requires_ack and k.acked_at is null) desc, d.title
  limit 500;
end
$$;

-- Manager list: people = active people with an account in the audience.
create function private.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer, audience text, target_ids uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.id, d.title, d.category, d.description, d.requires_ack, d.valid_until, d.status, d.current_version,
    v.file_path, v.file_name, v.size_bytes, v.created_at,
    (select count(*)::int from public.document_acks k join public.employees e on e.id = k.employee_id
      where k.document_id = d.id and k.version = d.current_version and e.status <> 'left'
        and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))),
    (select count(*)::int from public.employees e
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
        and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))),
    d.audience, array(select coalesce(t.department_id, t.location_id, t.employee_id)
      from public.document_targets t where t.document_id = d.id)
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  where d.tenant_id = p_tenant_id
  order by d.status, d.title
  limit 500;
end
$$;

create or replace function private.document_report(p_document_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  d public.company_documents;
begin
  select * into d from public.company_documents where id = p_document_id;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, k.acked_at
  from public.employees e
  left join public.document_acks k on k.employee_id = e.id and k.document_id = d.id and k.version = d.current_version
  where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create or replace function private.document_ack_report(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.title, d.current_version, e.employee_no, e.first_name || ' ' || e.last_name, k.acked_at
  from public.company_documents d
  join public.employees e on e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and d.status = 'active' and d.requires_ack
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by d.title, k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create or replace function private.run_document_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  v_stage smallint;
  v_count int := 0;
begin
  -- a) expiry
  for d in select c.* from public.company_documents c join public.tenants t on t.id = c.tenant_id
    where c.status = 'active' and t.status in ('trial', 'active') for update of c skip locked loop
    v_stage := case when d.valid_until is null or d.valid_until > current_date + 30 then 0
      when d.valid_until < current_date then 2 else 1 end;
    if v_stage > d.expiry_stage then
      insert into public.notifications (tenant_id, employee_id, kind, data)
      select distinct e.tenant_id, e.id, 'document_expiring',
        jsonb_build_object('title', d.title, 'document_id', d.id, 'expired', v_stage = 2)
      from public.employees e
      join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'documents.manage'
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null;
      v_count := v_count + 1;
    end if;
    if v_stage <> d.expiry_stage then
      update public.company_documents set expiry_stage = v_stage where id = d.id;
    end if;
  end loop;

  -- b) unconfirmed people
  for d in select c.*, v.created_at as published_at
    from public.company_documents c
    join public.tenants t on t.id = c.tenant_id
    join public.document_versions v on v.document_id = c.id and v.version = c.current_version
    where c.status = 'active' and c.requires_ack and t.status in ('trial', 'active') and c.reminder_count < 3
      and v.created_at <= now() - interval '3 days'
      and (c.last_reminded_at is null or c.last_reminded_at <= now() - interval '7 days')
    for update of c skip locked loop
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select e.tenant_id, e.id, 'document_reminder',
      jsonb_build_object('title', d.title, 'document_id', d.id, 'version', d.current_version)
    from public.employees e
    where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
      and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
      and not exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id);
    update public.company_documents set reminder_count = reminder_count + 1, last_reminded_at = now() where id = d.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

create or replace function private.checklist_task_done(p_task public.checklist_tasks, p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_task.done_at is not null
    or (p_task.system_check = 'assets_returned' and not exists (
      select 1 from public.asset_assignments s where s.employee_id = p_employee and s.returned_at is null))
    or (p_task.system_check = 'documents_confirmed' and not exists (
      select 1 from public.company_documents d
      where d.tenant_id = p_task.tenant_id and d.status = 'active' and d.requires_ack
        and (d.audience = 'all' or private.document_targets_employee(d.id, p_employee))
        and not exists (select 1 from public.document_acks k
          where k.document_id = d.id and k.version = d.current_version and k.employee_id = p_employee)))
$$;

create or replace function private.overview(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_out jsonb := '{}'::jsonb;
  v_me_json jsonb;
  v_firm jsonb := '{}'::jsonb;
begin
  select e.id into v_me from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me is null and not exists (select 1 from public.tenant_members m
      where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())) and not exists (
      select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_me is not null then
    v_me_json := jsonb_build_object(
      'approvals', (select count(*) from private.my_approvals(p_tenant_id)),
      'tasks', (select count(*) from private.my_checklist_tasks(p_tenant_id)),
      'tasks_overdue', (select count(*) from private.my_checklist_tasks(p_tenant_id) t where t.overdue),
      'documents', (select count(*) from public.company_documents d
        where d.tenant_id = p_tenant_id and d.status = 'active' and d.requires_ack
          and (d.audience = 'all' or private.document_targets_employee(d.id, v_me))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = v_me)),
      'assets', (select count(*) from public.asset_assignments s
        where s.employee_id = v_me and s.returned_at is null and s.confirmed_at is null));
    v_out := v_out || jsonb_build_object('me', v_me_json);
  end if;

  if v_me is not null then
    v_firm := v_firm || jsonb_build_object(
      'on_leave', coalesce((select jsonb_agg(x.full_name) from (
        select distinct c.full_name from private.leave_calendar(p_tenant_id, v_today, v_today) c
        where not c.pending order by c.full_name limit 8) x), '[]'::jsonb),
      'celebrations', coalesce((select jsonb_agg(jsonb_build_object('name', c.first_name || ' ' || c.last_name,
          'kind', c.kind)) from private.my_celebrations(p_tenant_id) c where c.on_date = v_today), '[]'::jsonb));
  end if;

  if private.has_permission(p_tenant_id, 'employees.view') then
    v_firm := v_firm || jsonb_build_object(
      'headcount', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'),
      'joined', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'
        and e.hire_date between v_today - 30 and v_today),
      'probation_ending', (select count(*) from public.employees e where e.tenant_id = p_tenant_id
        and e.status <> 'left' and e.probation_end_date between v_today and v_today + 30));
  end if;
  if private.has_permission(p_tenant_id, 'flows.view') then
    v_firm := v_firm || jsonb_build_object('requests_waiting',
      (select count(*) from public.flow_runs r where r.tenant_id = p_tenant_id and r.status = 'waiting'));
  end if;
  if private.has_permission(p_tenant_id, 'documents.manage') then
    v_firm := v_firm || jsonb_build_object(
      'documents_expiring', (select count(*) from public.company_documents d
        where d.tenant_id = p_tenant_id and d.status = 'active' and d.valid_until <= v_today + 30),
      'documents_unconfirmed', (select count(*) from public.employees e
        join public.company_documents d on d.tenant_id = e.tenant_id and d.status = 'active' and d.requires_ack
        where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
          and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id)));
  end if;
  if private.has_permission(p_tenant_id, 'checklists.manage') then
    v_firm := v_firm || jsonb_build_object(
      'checklists_open', (select count(*) from public.checklist_runs r
        where r.tenant_id = p_tenant_id and r.status = 'open'),
      'checklists_overdue', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
        where t.tenant_id = p_tenant_id and t.due_on < v_today and not private.checklist_task_done(t, r.employee_id)));
  end if;
  if private.has_permission(p_tenant_id, 'assets.manage') then
    v_firm := v_firm || jsonb_build_object(
      'assets_out', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null),
      'assets_unconfirmed', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null and s.confirmed_at is null),
      'assets_with_leavers', (select count(*) from public.asset_assignments s
        join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id and s.returned_at is null and e.status = 'left'));
  end if;
  return v_out || jsonb_build_object('firm', v_firm);
end
$$;

-- public wrappers (security invoker) ------------------------------------------------------------------------
create function public.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer,
  p_audience text default 'all', p_targets uuid[] default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_document(p_tenant_id, p_title, p_category, p_description, p_requires_ack, p_valid_until,
  p_file_path, p_file_name, p_size, p_audience, p_targets) $$;
create function public.update_document(p_document_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_audience text default null, p_targets uuid[] default null)
returns void language sql security invoker set search_path = ''
as $$ select private.update_document(p_document_id, p_title, p_category, p_description, p_requires_ack, p_valid_until,
  p_audience, p_targets) $$;
create function public.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer, audience text, target_ids uuid[])
language sql stable security invoker set search_path = ''
as $$ select * from private.list_documents(p_tenant_id) $$;

revoke all on function
  private.document_targets_employee(uuid, uuid), private.can_read_library(text),
  private.set_document_targets(public.company_documents, uuid[]),
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]),
  private.update_document(uuid, text, text, text, boolean, date, text, uuid[]), private.list_documents(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]),
  public.update_document(uuid, text, text, text, boolean, date, text, uuid[]), public.list_documents(uuid)
  from public, anon, authenticated;
grant execute on function
  private.can_read_library(text),
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]),
  private.update_document(uuid, text, text, text, boolean, date, text, uuid[]), private.list_documents(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]),
  public.update_document(uuid, text, text, text, boolean, date, text, uuid[]), public.list_documents(uuid)
  to authenticated;
