-- Announcements: scheduled publishing and reminders.
-- * A draft can be scheduled for a future time (schedule_announcement); a scheduled announcement is frozen like a
--   published one (unschedule_announcement turns it back into a draft). private.run_scheduled_announcements (pg_cron,
--   every minute) publishes the due ones with the same logic as a manual publish (private.do_publish_announcement).
--   If nobody matches the audience any more at that time, it goes back to a draft instead of failing every minute.
-- * open_announcement also marks the reminder notification read.
-- * remind_announcement: the manager sends one reminder to the recipients who did not read it (or, when a
--   confirmation is asked, did not confirm). At most once per 24 hours per announcement. Notification kind
--   announcement_reminder (push "Duyuru hatırlatması", body: the announcement title).

alter table public.announcements add column publish_at timestamptz, add column last_reminded_at timestamptz;
alter table public.announcements drop constraint announcements_status_check;
alter table public.announcements add constraint announcements_status_check
  check (status in ('draft', 'scheduled', 'published', 'archived'));
alter table public.announcements add constraint announcements_schedule_check
  check ((status = 'scheduled') = (publish_at is not null) or status in ('published', 'archived'));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder'));

create function private.do_publish_announcement(p_id uuid)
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
  update public.announcements set status = 'published', published_at = now(), publish_at = null where id = v.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r where r.announcement_id = v.id;
  return v_n;
end
$$;

create or replace function private.publish_announcement(p_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.announcements where id = p_id;
  if v_tenant is null or not private.has_permission(v_tenant, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.do_publish_announcement(p_id);
end
$$;

create or replace function private.open_announcement(p_id uuid)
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
  where employee_id = v_emp and kind in ('announcement', 'announcement_reminder') and read_at is null and data ->> 'announcement_id' = p_id::text;
  return query
  select a.id, a.title, a.body, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at
  from public.announcements a join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = v_emp
  where a.id = p_id;
end
$$;

create function private.schedule_announcement(p_id uuid, p_at timestamptz)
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
  if v.status <> 'draft' then
    raise exception 'Yalnızca taslak zamanlanabilir' using errcode = '22023';
  end if;
  if p_at is null or p_at < now() + interval '1 minute' or p_at > now() + interval '1 year' then
    raise exception 'Yayın zamanı gelecekte (en çok bir yıl sonra) olmalı' using errcode = '22023';
  end if;
  update public.announcements set status = 'scheduled', publish_at = p_at where id = v.id;
end
$$;

create function private.unschedule_announcement(p_id uuid)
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
  if v.status <> 'scheduled' then
    raise exception 'Duyuru zamanlanmış değil' using errcode = '22023';
  end if;
  update public.announcements set status = 'draft', publish_at = null where id = v.id;
end
$$;

create function private.run_scheduled_announcements()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_done int := 0;
begin
  for r in select a.id from public.announcements a join public.tenants t on t.id = a.tenant_id
    where a.status = 'scheduled' and a.publish_at <= now() and t.status in ('trial', 'active')
    order by a.publish_at limit 50 for update of a skip locked loop
    begin
      perform private.do_publish_announcement(r.id);
      v_done := v_done + 1;
    exception when others then
      -- no recipient left (or similar): back to a draft so the manager sees it and nothing retries every minute
      update public.announcements set status = 'draft', publish_at = null where id = r.id;
    end;
  end loop;
  return v_done;
end
$$;

create function private.remind_announcement(p_id uuid)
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
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement_reminder', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r
  join public.employees e on e.id = r.employee_id and e.status <> 'left'
  where r.announcement_id = v.id and (r.read_at is null or (v.require_ack and r.acked_at is null));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Hatırlatılacak kimse kalmadı' using errcode = '22023';
  end if;
  update public.announcements set last_reminded_at = now() where id = v.id;
  return v_n;
end
$$;

create or replace function private.archive_announcement(p_id uuid)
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
  if v.status in ('draft', 'scheduled') then
    delete from public.announcements where id = v.id;
  else
    update public.announcements set status = 'archived' where id = v.id;
  end if;
end
$$;

drop function public.list_announcements(uuid);
drop function private.list_announcements(uuid);

create function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz, last_reminded_at timestamptz)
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
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int, a.publish_at, a.last_reminded_at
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
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz, last_reminded_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_announcements(p_tenant_id) $$;

create function public.schedule_announcement(p_id uuid, p_at timestamptz)
returns void language sql security invoker set search_path = ''
as $$ select private.schedule_announcement(p_id, p_at) $$;
create function public.unschedule_announcement(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.unschedule_announcement(p_id) $$;
create function public.remind_announcement(p_id uuid)
returns int language sql security invoker set search_path = ''
as $$ select private.remind_announcement(p_id) $$;

revoke all on function private.do_publish_announcement(uuid), private.schedule_announcement(uuid, timestamptz),
  private.unschedule_announcement(uuid), private.run_scheduled_announcements(), private.remind_announcement(uuid),
  private.list_announcements(uuid), public.list_announcements(uuid), public.schedule_announcement(uuid, timestamptz),
  public.unschedule_announcement(uuid), public.remind_announcement(uuid) from public, anon, authenticated;
grant execute on function private.schedule_announcement(uuid, timestamptz), private.unschedule_announcement(uuid),
  private.remind_announcement(uuid), private.list_announcements(uuid), public.list_announcements(uuid),
  public.schedule_announcement(uuid, timestamptz), public.unschedule_announcement(uuid),
  public.remind_announcement(uuid) to authenticated;

select cron.schedule('announcements-scheduled', '* * * * *', 'select private.run_scheduled_announcements()');
