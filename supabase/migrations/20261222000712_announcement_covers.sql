-- Announcement covers (Faz 4): every announcement has a type; the type picks its cover.
-- * announcements.kind: general, hr, operations, policy, urgent, training, event, birthday, hire, anniversary.
--   The artwork lives in brand/announcement-covers (web imports the SVGs, mobile bundles them); the database only
--   stores the key. Default general, so existing announcements keep working.
-- * my_announcements, open_announcement and list_announcements return kind (a new column; callers that read by
--   name are unaffected). save_announcement takes p_kind (default general).

alter table public.announcements add column kind text not null default 'general'
  check (kind in ('general', 'hr', 'operations', 'policy', 'urgent', 'training', 'event', 'birthday', 'hire', 'anniversary'));

drop function public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean);
drop function private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean);
drop function public.my_announcements(uuid);
drop function private.my_announcements(uuid);
drop function public.open_announcement(uuid);
drop function private.open_announcement(uuid);
drop function public.list_announcements(uuid);
drop function private.list_announcements(uuid);

create function private.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean, p_kind text default 'general')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_audience = 'departments' and coalesce(cardinality(p_departments), 0) = 0 then
    raise exception 'En az bir bölüm seçin' using errcode = '22023';
  end if;
  if p_audience = 'employees' and coalesce(cardinality(p_employees), 0) = 0 then
    raise exception 'En az bir kişi seçin' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_departments, '{}')) d
      where not exists (select 1 from public.departments x where x.id = d and x.tenant_id = p_tenant_id))
    or exists (select 1 from unnest(coalesce(p_employees, '{}')) e
      where not exists (select 1 from public.employees x where x.id = e and x.tenant_id = p_tenant_id)) then
    raise exception 'Seçilen bölüm ya da kişi bu firmada yok' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.announcements (tenant_id, title, body, audience, require_ack, kind, created_by)
    values (p_tenant_id, p_title, p_body, p_audience, coalesce(p_require_ack, false), coalesce(p_kind, 'general'), (select auth.uid()))
    returning id into v_id;
  else
    update public.announcements set title = p_title, body = p_body, audience = p_audience,
      require_ack = coalesce(p_require_ack, false), kind = coalesce(p_kind, 'general')
    where id = v_id and tenant_id = p_tenant_id and status = 'draft';
    if not found then
      raise exception 'Yayınlanmış duyuru değiştirilemez' using errcode = '22023';
    end if;
    delete from public.announcement_targets where announcement_id = v_id;
  end if;
  if p_audience = 'departments' then
    insert into public.announcement_targets (announcement_id, tenant_id, department_id)
    select v_id, p_tenant_id, d from (select distinct unnest(p_departments) d) x;
  elsif p_audience = 'employees' then
    insert into public.announcement_targets (announcement_id, tenant_id, employee_id)
    select v_id, p_tenant_id, e from (select distinct unnest(p_employees) e) x;
  end if;
  return v_id;
end
$$;

create function public.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean, p_kind text default 'general')
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_announcement(p_tenant_id, p_id, p_title, p_body, p_audience, p_departments, p_employees, p_require_ack, p_kind) $$;

create function private.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz, acked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by a.published_at desc
  limit 100
$$;

create function public.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_announcements(p_tenant_id) $$;

create function private.open_announcement(p_id uuid)
returns table (id uuid, title text, body text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz, acked_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_emp uuid;
begin
  select r.employee_id into v_emp
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.announcement_id = p_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.announcement_recipients set read_at = now() where announcement_id = p_id and employee_id = v_emp and read_at is null;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind = 'announcement' and read_at is null and data ->> 'announcement_id' = p_id::text;
  return query
  select a.id, a.title, a.body, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at
  from public.announcements a join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = v_emp
  where a.id = p_id;
end
$$;

create function public.open_announcement(p_id uuid)
returns table (id uuid, title text, body text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz, acked_at timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.open_announcement(p_id) $$;

create function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select a.id, a.title, a.status, a.audience, a.kind, a.require_ack, a.created_at, a.published_at,
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int
  from public.announcements a
  left join public.announcement_recipients r on r.announcement_id = a.id
  where a.tenant_id = p_tenant_id
  group by a.id
  order by a.created_at desc
  limit 200;
end
$$;

create function public.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_announcements(p_tenant_id) $$;

revoke all on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text), private.my_announcements(uuid),
  private.open_announcement(uuid), private.list_announcements(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text), public.my_announcements(uuid),
  public.open_announcement(uuid), public.list_announcements(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text), private.my_announcements(uuid),
  private.open_announcement(uuid), private.list_announcements(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text), public.my_announcements(uuid),
  public.open_announcement(uuid), public.list_announcements(uuid)
  to authenticated;
