-- Announcements redesign:
-- * A publisher line (name, job, department or department only), pinning, up to 5 files and up to 8 links to
--   records in the system (document, policy, survey, training, request form).
-- * A recipient only gets the links to records they may open; a manager gets all of them.
-- * save_announcement is unchanged; the new parts are saved by set_announcement_extras. my_announcements,
--   list_announcements and announcement_report return new columns (callers that read by name are unaffected).
-- * announcements.file_path/file_name are no longer used (their rows move to announcement_files).

alter table public.announcements
  add column pinned_at timestamptz,
  add column signed text not null default 'none' check (signed in ('person', 'department', 'none')),
  add column publisher_id uuid references public.employees (id) on delete set null;
create index announcements_publisher on public.announcements (publisher_id) where publisher_id is not null;

create table public.announcement_files (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null,
  tenant_id uuid not null,
  path text not null,
  name text not null check (length(name) between 1 and 200),
  size_bytes bigint,
  position smallint not null,
  unique (announcement_id, path),
  foreign key (announcement_id, tenant_id) references public.announcements (id, tenant_id) on delete cascade
);
create index announcement_files_tenant on public.announcement_files (tenant_id);
create index announcement_files_path on public.announcement_files (path);

create table public.announcement_links (
  announcement_id uuid not null,
  tenant_id uuid not null,
  kind text not null check (kind in ('document', 'policy', 'survey', 'training', 'request')),
  -- Checked when saved; a record that is gone later is simply not shown.
  target_id uuid not null,
  position smallint not null,
  primary key (announcement_id, kind, target_id),
  foreign key (announcement_id, tenant_id) references public.announcements (id, tenant_id) on delete cascade
);
create index announcement_links_tenant on public.announcement_links (tenant_id);

alter table public.announcement_files enable row level security;
alter table public.announcement_links enable row level security;
revoke all on public.announcement_files, public.announcement_links from anon, authenticated;
grant select on public.announcement_files, public.announcement_links to authenticated;
grant all on public.announcement_files, public.announcement_links to service_role;
create policy announcement_files_manager_read on public.announcement_files for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));
create policy announcement_links_manager_read on public.announcement_links for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));
create trigger support_audit after insert or update or delete on public.announcement_files
  for each row execute function private.write_support_audit();
create trigger support_audit after insert or update or delete on public.announcement_links
  for each row execute function private.write_support_audit();

insert into public.announcement_files (announcement_id, tenant_id, path, name, size_bytes, position)
select a.id, a.tenant_id, a.file_path, coalesce(a.file_name, 'dosya'),
  (select (o.metadata ->> 'size')::bigint from storage.objects o
    where o.bucket_id = 'announcement-files' and o.name = a.file_path), 1
from public.announcements a where a.file_path is not null;
update public.announcements set file_path = null, file_name = null where file_path is not null;

------------------------------------------------------------------------------------------------ links
-- The record's title when it may be linked (p_emp null) or opened by that person; null otherwise.
create function private.announcement_link_title(p_tenant uuid, p_kind text, p_target uuid, p_emp uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'document' then (select d.title from public.company_documents d
      where d.id = p_target and d.tenant_id = p_tenant and d.status = 'active'
        and private.tenant_has_feature(p_tenant, 'documents')
        and (p_emp is null or d.audience = 'all' or private.document_targets_employee(d.id, p_emp)))
    when 'policy' then (select p.name from public.policies p
      where p.id = p_target and p.tenant_id = p_tenant and p.employee_visible
        and private.tenant_has_feature(p_tenant, 'flows')
        and exists (select 1 from public.policy_versions v where v.policy_id = p.id and v.status = 'published'))
    when 'survey' then (select s.title from private.surveys s
      where s.id = p_target and s.tenant_id = p_tenant and s.status = 'open'
        and private.tenant_has_feature(p_tenant, 'survey')
        and (p_emp is null or exists (select 1 from private.survey_participants x
          where x.survey_id = s.id and x.employee_id = p_emp)))
    when 'training' then (select t.name from public.trainings t where t.id = p_target and t.tenant_id = p_tenant
      and private.tenant_has_feature(p_tenant, 'training'))
    when 'request' then (select f.name from public.flows f
      where f.id = p_target and f.tenant_id = p_tenant
        and private.tenant_has_feature(p_tenant, private.flow_feature(f.id))
        and exists (select 1 from public.flow_versions v
          where v.flow_id = f.id and v.status = 'published' and v.definition ? 'form')
        and (p_emp is null or exists (select 1 from public.employees e
          where e.id = p_emp and e.status in ('active', 'on_leave', 'leaving'))))
  end
$$;

create function private.announcement_link_options(p_tenant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'title', x.title)
      order by x.kind, x.title, x.id), '[]')
    from (
      select c.kind, c.id, private.announcement_link_title(p_tenant_id, c.kind, c.id, null) as title
      from (
        select 'document' as kind, id from public.company_documents where tenant_id = p_tenant_id
        union all select 'policy', id from public.policies where tenant_id = p_tenant_id
        union all select 'survey', id from private.surveys where tenant_id = p_tenant_id
        union all select 'training', id from public.trainings where tenant_id = p_tenant_id
        union all select 'request', id from public.flows where tenant_id = p_tenant_id
      ) c
    ) x
    where x.title is not null);
end
$$;

------------------------------------------------------------------------------------------------ extras
-- Draft only. A null argument leaves that part as it is.
create function private.set_announcement_extras(p_id uuid, p_signed text, p_files jsonb, p_links jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.announcements;
begin
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status <> 'draft' then
    raise exception 'Yayınlanmış duyuru değiştirilemez' using errcode = '22023';
  end if;
  if p_signed is not null then
    if p_signed not in ('person', 'department', 'none') then
      raise exception 'Geçersiz yayınlayan seçimi' using errcode = '22023';
    end if;
    update public.announcements set signed = p_signed,
      publisher_id = case when p_signed <> 'none' then private.my_card(v.tenant_id) end
    where id = v.id;
  end if;
  if p_files is not null then
    if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 5 then
      raise exception 'En çok 5 dosya ekleyebilirsiniz' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_files) f
        where not coalesce((f ->> 'path') like v.tenant_id || '/' || v.id || '/%', false)
          or not exists (select 1 from storage.objects o
            where o.bucket_id = 'announcement-files' and o.name = f ->> 'path')) then
      raise exception 'Dosya bulunamadı, yeniden ekleyin' using errcode = '22023';
    end if;
    delete from public.announcement_files where announcement_id = v.id;
    insert into public.announcement_files (announcement_id, tenant_id, path, name, size_bytes, position)
    select v.id, v.tenant_id, f.value ->> 'path',
      left(coalesce(nullif(btrim(f.value ->> 'name'), ''), 'dosya'), 200),
      (select (o.metadata ->> 'size')::bigint from storage.objects o
        where o.bucket_id = 'announcement-files' and o.name = f.value ->> 'path'),
      f.n
    from jsonb_array_elements(p_files) with ordinality f(value, n);
  end if;
  if p_links is not null then
    if jsonb_typeof(p_links) <> 'array' or jsonb_array_length(p_links) > 8 then
      raise exception 'En çok 8 bağlantı ekleyebilirsiniz' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_links) l
        where private.announcement_link_title(v.tenant_id, l ->> 'kind', (l ->> 'id')::uuid, null) is null) then
      raise exception 'Bağlantı verilen kayıt bulunamadı' using errcode = '22023';
    end if;
    delete from public.announcement_links where announcement_id = v.id;
    insert into public.announcement_links (announcement_id, tenant_id, kind, target_id, position)
    select v.id, v.tenant_id, l.value ->> 'kind', (l.value ->> 'id')::uuid, min(l.n)
    from jsonb_array_elements(p_links) with ordinality l(value, n)
    group by 3, 4;
  end if;
end
$$;

-- Open panel tabs from before still send one file; a new file replaces the old ones.
create or replace function private.set_announcement_file(p_id uuid, p_path text, p_name text)
returns void language sql security definer set search_path = '' as $$
  select private.set_announcement_extras(p_id, null,
    case when p_path is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('path', p_path, 'name', p_name)) end, null)
$$;

create or replace function private.announcement_file(p_id uuid)
returns table (path text, name text) language sql stable security definer set search_path = '' as $$
  select f.path, f.name from public.announcement_files f
  where f.announcement_id = p_id and private.announcement_file_access(f.path, false)
  order by f.position limit 1
$$;

-- Publisher, files and links of one announcement. p_manage: the manager's view (every link); otherwise what
-- this recipient may open.
create function private.announcement_details(p_id uuid, p_manage boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v public.announcements;
  v_emp uuid;
begin
  select * into v from public.announcements where id = p_id;
  if p_manage then
    if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  else
    v_emp := private.announcement_reader(p_id);
    if v_emp is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  return jsonb_build_object(
    'audience', v.audience,
    'signed', v.signed,
    'publisher', (
      select jsonb_build_object(
        'name', case when v.signed = 'person' then e.first_name || ' ' || e.last_name end,
        'job', case when v.signed = 'person' then p.name end,
        'department', d.name)
      from public.employees e
      left join public.positions p on p.id = e.position_id
      left join public.departments d on d.id = p.department_id
      where e.id = v.publisher_id and v.signed <> 'none' and e.anonymized_at is null
        and (v.signed = 'person' or d.id is not null)),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('path', f.path, 'name', f.name, 'size', f.size_bytes)
        order by f.position), '[]')
      from public.announcement_files f where f.announcement_id = v.id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'id', l.target_id, 'title', l.title)
        order by l.position), '[]')
      from (select x.kind, x.target_id, x.position,
          private.announcement_link_title(v.tenant_id, x.kind, x.target_id, v_emp) as title
        from public.announcement_links x where x.announcement_id = v.id) l
      where l.title is not null));
end
$$;

------------------------------------------------------------------------------------------------ pin, reach
create function private.pin_announcement(p_id uuid, p_pinned boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.announcements where id = p_id;
  if v_tenant is null or not private.has_permission(v_tenant, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.announcements set pinned_at = case when p_pinned then coalesce(pinned_at, now()) end
  where id = p_id;
end
$$;

-- How many people publishing would reach now. Same rule as announcement_matches, for an unsaved draft.
create function private.announcement_reach(p_tenant_id uuid, p_audience text, p_targets uuid[])
returns int language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    select count(*)::int from public.employees e
    where e.tenant_id = p_tenant_id and e.status <> 'left' and (p_audience = 'all'
      or (p_audience = 'employees' and e.id = any (p_targets))
      or (p_audience = 'locations' and e.location_id = any (p_targets))
      or (p_audience = 'departments' and exists (select 1 from public.positions p
        where p.id = e.position_id and p.department_id = any (p_targets)))));
end
$$;

------------------------------------------------------------------------------------------------ lists
drop function public.my_announcements(uuid);
drop function private.my_announcements(uuid);
create function private.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz,
  acked_at timestamptz, summary text, pinned boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.title, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at,
    left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      a.body, '\[([^\]]*)\]\([^)]*\)', '\1', 'g'),
      '(^|\n)\s*(#{1,6}|>|-{3,}|[-*]|[0-9]+\.)\s*', '\1', 'g'),
      '(\*\*|~~|\*)', '', 'g'),
      '\s+', ' ', 'g')), 140) as summary,
    a.pinned_at is not null as pinned
  from public.employees e
  join public.announcements a on a.tenant_id = e.tenant_id and a.status = 'published'
  left join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = e.id
  where e.tenant_id = p_tenant_id and (r.employee_id is not null or private.announcement_matches(a, e)) and private.tenant_has_feature(p_tenant_id, 'announcements') and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by (a.pinned_at is null), a.published_at desc
  limit 100
$$;
create function public.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz,
  acked_at timestamptz, summary text, pinned boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_announcements(p_tenant_id) $$;

drop function public.list_announcements(uuid);
drop function private.list_announcements(uuid);
create function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz,
  last_reminded_at timestamptz, auto_remind boolean, pinned boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select a.id, a.title, a.status, a.audience, a.kind, a.require_ack, a.created_at, a.published_at,
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int, a.publish_at, a.last_reminded_at,
    a.auto_remind, a.pinned_at is not null
  from public.announcements a
  left join public.announcement_recipients r on r.announcement_id = a.id and not r.late
  where a.tenant_id = p_tenant_id
  group by a.id
  order by (a.pinned_at is null or a.status = 'archived'), a.created_at desc
  limit 200;
end
$$;
create function public.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz,
  last_reminded_at timestamptz, auto_remind boolean, pinned boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_announcements(p_tenant_id) $$;

drop function public.announcement_report(uuid);
drop function private.announcement_report(uuid);
create function private.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz, late boolean,
  department text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.announcements a
    where a.id = p_id and private.has_permission(a.tenant_id, 'announcements.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, r.read_at, r.acked_at, coalesce(r.late, true), d.name
  from public.announcements a
  join public.employees e on e.tenant_id = a.tenant_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = e.id
  where a.id = p_id and (r.employee_id is not null
    or (a.status = 'published' and e.status <> 'left' and private.announcement_matches(a, e)))
  order by coalesce(r.late, true), r.acked_at nulls first, r.read_at nulls first, e.first_name, e.last_name, e.id;
end
$$;
create function public.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz, late boolean,
  department text)
language sql stable security invoker set search_path = ''
as $$ select * from private.announcement_report(p_id) $$;

create function public.set_announcement_extras(p_id uuid, p_signed text default null, p_files jsonb default null,
  p_links jsonb default null) returns void language sql security invoker set search_path = ''
as $$ select private.set_announcement_extras(p_id, p_signed, p_files, p_links) $$;
create function public.announcement_details(p_id uuid, p_manage boolean default false) returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.announcement_details(p_id, p_manage) $$;
create function public.announcement_link_options(p_tenant_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.announcement_link_options(p_tenant_id) $$;
create function public.pin_announcement(p_id uuid, p_pinned boolean) returns void
language sql security invoker set search_path = ''
as $$ select private.pin_announcement(p_id, p_pinned) $$;
create function public.announcement_reach(p_tenant_id uuid, p_audience text, p_targets uuid[] default null)
returns int language sql stable security invoker set search_path = ''
as $$ select private.announcement_reach(p_tenant_id, p_audience, p_targets) $$;

revoke all on function private.announcement_link_title(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function
  private.announcement_link_options(uuid), public.announcement_link_options(uuid),
  private.set_announcement_extras(uuid, text, jsonb, jsonb), public.set_announcement_extras(uuid, text, jsonb, jsonb),
  private.announcement_details(uuid, boolean), public.announcement_details(uuid, boolean),
  private.pin_announcement(uuid, boolean), public.pin_announcement(uuid, boolean),
  private.announcement_reach(uuid, text, uuid[]), public.announcement_reach(uuid, text, uuid[]),
  private.my_announcements(uuid), public.my_announcements(uuid),
  private.list_announcements(uuid), public.list_announcements(uuid),
  private.announcement_report(uuid), public.announcement_report(uuid)
  from public, anon, authenticated;
grant execute on function
  private.announcement_link_options(uuid), public.announcement_link_options(uuid),
  private.set_announcement_extras(uuid, text, jsonb, jsonb), public.set_announcement_extras(uuid, text, jsonb, jsonb),
  private.announcement_details(uuid, boolean), public.announcement_details(uuid, boolean),
  private.pin_announcement(uuid, boolean), public.pin_announcement(uuid, boolean),
  private.announcement_reach(uuid, text, uuid[]), public.announcement_reach(uuid, text, uuid[]),
  private.my_announcements(uuid), public.my_announcements(uuid),
  private.list_announcements(uuid), public.list_announcements(uuid),
  private.announcement_report(uuid), public.announcement_report(uuid)
  to authenticated;

------------------------------------------------------------------------------------------------ files elsewhere
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;
-- The daily clean-up keeps the files the new table refers to.
select pg_temp.patch('public.anonymized_tenant_files()',
  'not exists (select 1 from public.announcements a where a.file_path = o.name)',
  'not exists (select 1 from public.announcement_files a where a.path = o.name)');
select pg_temp.patch('private.export_tenant_data(uuid, boolean)',
  $a$select 'announcement-files', an.file_path, 'duyurular', an.title
    from public.announcements an where an.tenant_id = p_tenant_id and an.file_path is not null$a$,
  $b$select 'announcement-files', af.path, 'duyurular', an.title
    from public.announcement_files af join public.announcements an on an.id = af.announcement_id
    where af.tenant_id = p_tenant_id$b$);
