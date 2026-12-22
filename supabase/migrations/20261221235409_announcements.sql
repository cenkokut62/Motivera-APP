-- Announcements, first part (Faz 4; doc §10): publish and read confirmation.
-- * announcements: a draft is edited by people with announcements.manage; a published one is frozen (what people
--   confirmed must not change) and can only be archived. Audience: the whole firm, chosen departments, or chosen people.
-- * Publishing fixes the recipients (announcement_recipients, everyone not left who matches at that moment), writes an
--   in-app notification (kind announcement; the push path sends it) and starts the report: read_at on first open,
--   acked_at when the person confirms (only for announcements that require it).
-- * Everything is written through RPCs; tables are readable by managers, recipients read through my_announcements /
--   open_announcement. Shortcut: no scheduled publishing, attachments, targeting by team or location, or surveys yet.
-- * The push text for an announcement is "Yeni duyuru" with the announcement title (firm content, no person data).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('announcements.manage', 'announcements');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['announcements.manage'] where name = 'İK';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement'));

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 150),
  body text not null check (length(btrim(body)) between 1 and 5000),
  audience text not null default 'all' check (audience in ('all', 'departments', 'employees')),
  require_ack boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by uuid,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (id, tenant_id)
);
create index announcements_tenant_idx on public.announcements (tenant_id, created_at desc);

create table public.announcement_targets (
  announcement_id uuid not null,
  tenant_id uuid not null,
  department_id uuid references public.departments (id) on delete cascade,
  employee_id uuid,
  foreign key (announcement_id, tenant_id) references public.announcements (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check ((department_id is null) <> (employee_id is null))
);
create unique index announcement_targets_dept on public.announcement_targets (announcement_id, department_id) where department_id is not null;
create unique index announcement_targets_emp on public.announcement_targets (announcement_id, employee_id) where employee_id is not null;
create index announcement_targets_tenant_idx on public.announcement_targets (tenant_id);
create index announcement_targets_department_idx on public.announcement_targets (department_id);
create index announcement_targets_employee_idx on public.announcement_targets (employee_id, tenant_id);

create table public.announcement_recipients (
  announcement_id uuid not null,
  tenant_id uuid not null,
  employee_id uuid not null,
  read_at timestamptz,
  acked_at timestamptz,
  primary key (announcement_id, employee_id),
  foreign key (announcement_id, tenant_id) references public.announcements (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index announcement_recipients_employee_idx on public.announcement_recipients (employee_id, tenant_id);
create index announcement_recipients_tenant_idx on public.announcement_recipients (tenant_id);

alter table public.announcements enable row level security;
alter table public.announcement_targets enable row level security;
alter table public.announcement_recipients enable row level security;
revoke all on public.announcements, public.announcement_targets, public.announcement_recipients from anon, authenticated;
grant select on public.announcements, public.announcement_targets, public.announcement_recipients to authenticated;

create policy announcements_select on public.announcements for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));
create policy announcement_targets_select on public.announcement_targets for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));
create policy announcement_recipients_select on public.announcement_recipients for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage') or private.is_my_employee(employee_id));

-- Manager side ----------------------------------------------------------------------------------------------
create function private.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean)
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
    insert into public.announcements (tenant_id, title, body, audience, require_ack, created_by)
    values (p_tenant_id, p_title, p_body, p_audience, coalesce(p_require_ack, false), (select auth.uid()))
    returning id into v_id;
  else
    update public.announcements set title = p_title, body = p_body, audience = p_audience,
      require_ack = coalesce(p_require_ack, false)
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

create function private.publish_announcement(p_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  v_n int;
begin
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status <> 'draft' then
    raise exception 'Duyuru zaten yayınlanmış' using errcode = '22023';
  end if;
  insert into public.announcement_recipients (announcement_id, tenant_id, employee_id)
  select v.id, v.tenant_id, e.id
  from public.employees e
  join public.positions p on p.id = e.position_id
  where e.tenant_id = v.tenant_id and e.status <> 'left'
    and (v.audience = 'all'
      or (v.audience = 'departments' and exists (select 1 from public.announcement_targets t
        where t.announcement_id = v.id and t.department_id = p.department_id))
      or (v.audience = 'employees' and exists (select 1 from public.announcement_targets t
        where t.announcement_id = v.id and t.employee_id = e.id)));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Bu seçimde alıcı bulunamadı' using errcode = '22023';
  end if;
  update public.announcements set status = 'published', published_at = now() where id = v.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r where r.announcement_id = v.id;
  return v_n;
end
$$;

create function private.archive_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
begin
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status = 'draft' then
    delete from public.announcements where id = v.id;
  else
    update public.announcements set status = 'archived' where id = v.id;
  end if;
end
$$;

create function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, require_ack boolean, created_at timestamptz,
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
  select a.id, a.title, a.status, a.audience, a.require_ack, a.created_at, a.published_at,
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int
  from public.announcements a
  left join public.announcement_recipients r on r.announcement_id = a.id
  where a.tenant_id = p_tenant_id
  group by a.id
  order by a.created_at desc
  limit 200;
end
$$;

create function private.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.announcements a
    where a.id = p_id and private.has_permission(a.tenant_id, 'announcements.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select r.employee_id, e.first_name || ' ' || e.last_name, r.read_at, r.acked_at
  from public.announcement_recipients r join public.employees e on e.id = r.employee_id
  where r.announcement_id = p_id
  order by r.acked_at nulls first, r.read_at nulls first, e.first_name, e.last_name;
end
$$;

-- Recipient side --------------------------------------------------------------------------------------------
create function private.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, read_at timestamptz, acked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.published_at, a.require_ack, r.read_at, r.acked_at
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by a.published_at desc
  limit 100
$$;

create function private.open_announcement(p_id uuid)
returns table (id uuid, title text, body text, published_at timestamptz, require_ack boolean, read_at timestamptz, acked_at timestamptz)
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
  select a.id, a.title, a.body, a.published_at, a.require_ack, r.read_at, r.acked_at
  from public.announcements a join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = v_emp
  where a.id = p_id;
end
$$;

create function private.ack_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.announcement_recipients r set acked_at = coalesce(r.acked_at, now()), read_at = coalesce(r.read_at, now())
  from public.announcements a, public.employees e
  where r.announcement_id = p_id and a.id = r.announcement_id and a.status = 'published' and a.require_ack
    and e.id = r.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

-- Public wrappers (security invoker) ------------------------------------------------------------------------
create function public.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_announcement(p_tenant_id, p_id, p_title, p_body, p_audience, p_departments, p_employees, p_require_ack) $$;
create function public.publish_announcement(p_id uuid)
returns int language sql security invoker set search_path = ''
as $$ select private.publish_announcement(p_id) $$;
create function public.archive_announcement(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.archive_announcement(p_id) $$;
create function public.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_announcements(p_tenant_id) $$;
create function public.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.announcement_report(p_id) $$;
create function public.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, read_at timestamptz, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_announcements(p_tenant_id) $$;
create function public.open_announcement(p_id uuid)
returns table (id uuid, title text, body text, published_at timestamptz, require_ack boolean, read_at timestamptz, acked_at timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.open_announcement(p_id) $$;
create function public.ack_announcement(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.ack_announcement(p_id) $$;

revoke all on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean), private.publish_announcement(uuid),
  private.archive_announcement(uuid), private.list_announcements(uuid), private.announcement_report(uuid),
  private.my_announcements(uuid), private.open_announcement(uuid), private.ack_announcement(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean), public.publish_announcement(uuid),
  public.archive_announcement(uuid), public.list_announcements(uuid), public.announcement_report(uuid),
  public.my_announcements(uuid), public.open_announcement(uuid), public.ack_announcement(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean), private.publish_announcement(uuid),
  private.archive_announcement(uuid), private.list_announcements(uuid), private.announcement_report(uuid),
  private.my_announcements(uuid), private.open_announcement(uuid), private.ack_announcement(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean), public.publish_announcement(uuid),
  public.archive_announcement(uuid), public.list_announcements(uuid), public.announcement_report(uuid),
  public.my_announcements(uuid), public.open_announcement(uuid), public.ack_announcement(uuid)
  to authenticated;

-- Push: the announcement title travels as the push body (firm content, no person data) ---------------------
create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
    where e.id = new.employee_id) then
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (new.tenant_id, new.run_id, 'push:' || new.id, 'push', new.kind,
      jsonb_build_object('employee_id', new.employee_id),
      jsonb_build_object('decision', new.data -> 'decision', 'title', new.data -> 'title'))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;

create or replace function public.claim_push(p_limit int default 25)
returns table (id uuid, kind text, data jsonb, attempts int, tokens text[], tenant_slug text, run_id uuid, flow_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and t.status in ('trial', 'active')
    where o.status = 'pending' and o.channel = 'push' and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.template, l.data, l.attempts,
    coalesce((select array_agg(pt.token) from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
      where e.id = private.try_uuid(l.recipient ->> 'employee_id')), '{}'),
    t.slug, l.run_id, coalesce(f.name, l.data ->> 'title')
  from leased l join public.tenants t on t.id = l.tenant_id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id;
end
$$;
