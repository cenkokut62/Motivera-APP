-- Documents redesign:
-- * document_report also returns the department of each person.
-- * my_documents also returns the note of the current version ("what changed").
-- * remind_document: a manager reminds the people who have not confirmed the current version, at most once a day.
--   It sets last_reminded_at, so the daily job waits a week; it does not use up the job's three reminders.
-- * document_stats: the figures on the management tab, with the same figures 30 days ago.

drop function public.document_report(uuid);
drop function private.document_report(uuid);
drop function public.my_documents(uuid);
drop function private.my_documents(uuid);

create function private.document_report(p_document_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz, department text)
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
  select e.id, e.first_name || ' ' || e.last_name, k.acked_at, dp.name
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments dp on dp.id = p.department_id
  left join public.document_acks k on k.employee_id = e.id and k.document_id = d.id and k.version = d.current_version
  where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create function private.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz,
  note text)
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
    v.file_name, v.size_bytes, v.created_at, k.acked_at, v.note
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  left join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid())
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'documents') and d.status = 'active'
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by (d.requires_ack and k.acked_at is null) desc, d.title
  limit 500;
end
$$;

create function private.remind_document(p_document_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  v_count integer;
begin
  select * into d from public.company_documents where id = p_document_id for update;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage')
    or not private.tenant_has_feature(d.tenant_id, 'documents') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if d.status <> 'active' or not d.requires_ack then
    raise exception 'Bu evrak için onay beklenmiyor' using errcode = '22023';
  end if;
  if d.last_reminded_at is not null and d.last_reminded_at > now() - interval '24 hours' then
    raise exception 'Son 24 saat içinde hatırlatma gönderildi' using errcode = '22023';
  end if;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select e.tenant_id, e.id, 'document_reminder',
    jsonb_build_object('title', d.title, 'document_id', d.id, 'version', d.current_version)
  from public.employees e
  where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
    and not exists (select 1 from public.document_acks k
      where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id);
  get diagnostics v_count = row_count;
  if v_count > 0 then
    update public.company_documents set last_reminded_at = now() where id = d.id;
  end if;
  return v_count;
end
$$;

-- "Before" counts the version that was published then, among today's audience who already had a card then.
create function private.document_stats(p_tenant_id uuid)
returns table (added integer, acked integer, expected integer, acked_before integer, expected_before integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_then timestamptz := now() - interval '30 days';
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  with docs as (
    select c.id, c.audience, c.current_version,
      (select max(v.version) from public.document_versions v where v.document_id = c.id and v.created_at <= v_then) as version_then
    from public.company_documents c
    where c.tenant_id = p_tenant_id and c.status = 'active' and c.requires_ack
  ), pairs as (
    select d.current_version, d.version_then, e.created_at <= v_then as was_there,
      exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.employee_id = e.id and k.version = d.current_version) as now_ok,
      exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.employee_id = e.id and k.version = d.version_then and k.acked_at <= v_then) as then_ok
    from docs d
    join public.employees e on e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
      and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  )
  select
    (select count(*)::int from public.company_documents c
      where c.tenant_id = p_tenant_id and c.status = 'active' and c.created_at >= date_trunc('month', now())),
    count(*) filter (where p.now_ok)::int,
    count(*)::int,
    count(*) filter (where p.version_then is not null and p.was_there and p.then_ok)::int,
    count(*) filter (where p.version_then is not null and p.was_there)::int
  from pairs p;
end
$$;

create function public.document_report(p_document_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz, department text)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_report(p_document_id) $$;
create function public.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz,
  note text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_documents(p_tenant_id) $$;
create function public.remind_document(p_document_id uuid)
returns integer language sql security invoker set search_path = ''
as $$ select private.remind_document(p_document_id) $$;
create function public.document_stats(p_tenant_id uuid)
returns table (added integer, acked integer, expected integer, acked_before integer, expected_before integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_stats(p_tenant_id) $$;

revoke all on function
  private.document_report(uuid), private.my_documents(uuid), private.remind_document(uuid), private.document_stats(uuid),
  public.document_report(uuid), public.my_documents(uuid), public.remind_document(uuid), public.document_stats(uuid)
  from public, anon, authenticated;
grant execute on function
  private.document_report(uuid), private.my_documents(uuid), private.remind_document(uuid), private.document_stats(uuid),
  public.document_report(uuid), public.my_documents(uuid), public.remind_document(uuid), public.document_stats(uuid)
  to authenticated;
