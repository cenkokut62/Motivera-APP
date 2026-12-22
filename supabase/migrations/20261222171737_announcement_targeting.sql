-- Announcements: location audience and automatic reminders (doc §10).
-- * audience 'locations' + announcement_targets.location_id. Recipients are still fixed at publishing.
-- * announcements.auto_remind: recipients who did not read (or, when a confirmation is asked, did not confirm) get the
--   same announcement_reminder as the manual button: 3 days after publishing, then weekly, at most 3 times. A manual
--   reminder pushes the next automatic one a week away. Off for existing announcements.
-- * private.run_announcement_reminders: pg_cron, daily 06:00 UTC = 09:00 Istanbul, active/trial firms only.
-- * The new RPC parameters have defaults, so an open panel tab keeps working.

alter table public.announcements drop constraint announcements_audience_check;
alter table public.announcements add constraint announcements_audience_check
  check (audience in ('all', 'departments', 'locations', 'employees'));
alter table public.announcements
  add column auto_remind boolean not null default false,
  add column reminder_count smallint not null default 0;

alter table public.announcement_targets
  add column location_id uuid references public.locations (id) on delete cascade;
alter table public.announcement_targets drop constraint announcement_targets_check;
alter table public.announcement_targets add constraint announcement_targets_check
  check (num_nonnulls(department_id, location_id, employee_id) = 1);
create unique index announcement_targets_loc on public.announcement_targets (announcement_id, location_id)
  where location_id is not null;
create index announcement_targets_location_idx on public.announcement_targets (location_id);

drop function public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text);
drop function private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text);
drop function public.list_announcements(uuid);
drop function private.list_announcements(uuid);

create function private.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean, p_kind text, p_locations uuid[], p_auto_remind boolean)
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
  if p_audience = 'locations' and coalesce(cardinality(p_locations), 0) = 0 then
    raise exception 'En az bir lokasyon seçin' using errcode = '22023';
  end if;
  if p_audience = 'employees' and coalesce(cardinality(p_employees), 0) = 0 then
    raise exception 'En az bir kişi seçin' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_departments, '{}')) d
      where not exists (select 1 from public.departments x where x.id = d and x.tenant_id = p_tenant_id))
    or exists (select 1 from unnest(coalesce(p_locations, '{}')) l
      where not exists (select 1 from public.locations x where x.id = l and x.tenant_id = p_tenant_id))
    or exists (select 1 from unnest(coalesce(p_employees, '{}')) e
      where not exists (select 1 from public.employees x where x.id = e and x.tenant_id = p_tenant_id)) then
    raise exception 'Seçilen bölüm, lokasyon ya da kişi bu firmada yok' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.announcements (tenant_id, title, body, audience, require_ack, kind, auto_remind, created_by)
    values (p_tenant_id, p_title, p_body, p_audience, coalesce(p_require_ack, false), coalesce(p_kind, 'general'),
      coalesce(p_auto_remind, false), (select auth.uid()))
    returning id into v_id;
  else
    update public.announcements set title = p_title, body = p_body, audience = p_audience,
      require_ack = coalesce(p_require_ack, false), kind = coalesce(p_kind, 'general'),
      auto_remind = coalesce(p_auto_remind, auto_remind)
    where id = v_id and tenant_id = p_tenant_id and status = 'draft';
    if not found then
      raise exception 'Yayınlanmış duyuru değiştirilemez' using errcode = '22023';
    end if;
    delete from public.announcement_targets where announcement_id = v_id;
  end if;
  if p_audience = 'departments' then
    insert into public.announcement_targets (announcement_id, tenant_id, department_id)
    select v_id, p_tenant_id, d from (select distinct unnest(p_departments) d) x;
  elsif p_audience = 'locations' then
    insert into public.announcement_targets (announcement_id, tenant_id, location_id)
    select v_id, p_tenant_id, l from (select distinct unnest(p_locations) l) x;
  elsif p_audience = 'employees' then
    insert into public.announcement_targets (announcement_id, tenant_id, employee_id)
    select v_id, p_tenant_id, e from (select distinct unnest(p_employees) e) x;
  end if;
  return v_id;
end
$$;

create or replace function private.do_publish_announcement(p_id uuid)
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
  if v.id is null or v.status not in ('draft', 'scheduled') then
    raise exception 'Duyuru zaten yayınlanmış' using errcode = '22023';
  end if;
  insert into public.announcement_recipients (announcement_id, tenant_id, employee_id)
  select v.id, v.tenant_id, e.id
  from public.employees e
  left join public.positions p on p.id = e.position_id
  where e.tenant_id = v.tenant_id and e.status <> 'left'
    and (v.audience = 'all' or exists (select 1 from public.announcement_targets t
      where t.announcement_id = v.id
        and (t.department_id = p.department_id or t.location_id = e.location_id or t.employee_id = e.id)));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Bu seçimde alıcı bulunamadı' using errcode = '22023';
  end if;
  update public.announcements set status = 'published', published_at = now(), publish_at = null where id = v.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r where r.announcement_id = v.id;
  return v_n;
end
$$;

-- Reminds the recipients who still have to read (or confirm); returns how many. Shared by the button and the daily job.
create function private.send_announcement_reminder(v public.announcements)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement_reminder', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r
  join public.employees e on e.id = r.employee_id and e.status <> 'left'
  where r.announcement_id = v.id and (r.read_at is null or (v.require_ack and r.acked_at is null));
  get diagnostics v_n = row_count;
  if v_n > 0 then
    update public.announcements set last_reminded_at = now() where id = v.id;
  end if;
  return v_n;
end
$$;

create or replace function private.remind_announcement(p_id uuid)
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
  if v.status <> 'published' then
    raise exception 'Yalnızca yayındaki duyuru için hatırlatma gönderilir' using errcode = '22023';
  end if;
  if v.last_reminded_at is not null and v.last_reminded_at > now() - interval '24 hours' then
    raise exception 'Bu duyuru için son 24 saatte hatırlatma gönderildi' using errcode = '22023';
  end if;
  v_n := private.send_announcement_reminder(v);
  if v_n = 0 then
    raise exception 'Hatırlatılacak kimse kalmadı' using errcode = '22023';
  end if;
  return v_n;
end
$$;

create function private.run_announcement_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  v_count int := 0;
begin
  for v in select a.* from public.announcements a
    join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
    where a.status = 'published' and a.auto_remind and a.reminder_count < 3
      and a.published_at between now() - interval '60 days' and now() - interval '3 days'
      and (a.last_reminded_at is null or a.last_reminded_at <= now() - interval '7 days')
    for update of a skip locked loop
    if private.send_announcement_reminder(v) > 0 then
      update public.announcements set reminder_count = reminder_count + 1 where id = v.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end
$$;

create function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz, last_reminded_at timestamptz,
  auto_remind boolean)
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
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int, a.publish_at, a.last_reminded_at,
    a.auto_remind
  from public.announcements a
  left join public.announcement_recipients r on r.announcement_id = a.id
  where a.tenant_id = p_tenant_id
  group by a.id
  order by a.created_at desc
  limit 200;
end
$$;

-- public wrappers (security invoker) ------------------------------------------------------------------------
create function public.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean, p_kind text default 'general',
  p_locations uuid[] default null, p_auto_remind boolean default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_announcement(p_tenant_id, p_id, p_title, p_body, p_audience, p_departments, p_employees,
  p_require_ack, p_kind, p_locations, p_auto_remind) $$;
create function public.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz, last_reminded_at timestamptz,
  auto_remind boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_announcements(p_tenant_id) $$;

revoke all on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean),
  private.send_announcement_reminder(public.announcements), private.run_announcement_reminders(),
  private.list_announcements(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean),
  public.list_announcements(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean),
  private.list_announcements(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean),
  public.list_announcements(uuid)
  to authenticated;

select cron.schedule('announcement-reminders', '0 6 * * *', 'select private.run_announcement_reminders()');
