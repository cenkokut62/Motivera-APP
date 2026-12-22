-- Automatic celebrations (Faz 4): birthdays, new hires and work anniversaries come from the staff cards, not from
-- announcements that people write.
-- * private.celebrations_for(tenant, day): who is celebrated on a day. Birthday: the day and month of birth (29 Feb is
--   celebrated on 28 Feb in common years); the year of birth is never returned. New hire: hire date up to 6 days ago.
--   Anniversary: the day and month of the hire date, 1 year or more. Only active and on-leave people.
-- * public.celebrations(tenant): today's list (Istanbul date) for any signed-in person of the firm; the mobile app and
--   the panel show it every day, whatever the firm chose for push.
-- * public.celebration_settings (per firm): which of the three kinds also send a push. Default off. Managed with
--   announcements.manage.
-- * private.run_celebrations(now): from 09:00 Istanbul time, once per day and kind, writes one in-app notification
--   (kind celebration; the push path sends it) to every other person of the firm for the kinds the firm turned on.
--   The push text is generic (no names): "Bugün doğum günü olan çalışma arkadaşlarınız var" and so on. pg_cron runs it
--   every 30 minutes.
-- * Avatars: a signed-in person of the firm may read the avatar of someone who is celebrated today (nothing else).
-- * The three kinds can no longer be written by hand: announcements.kind has a check, and the editor does not offer them.

alter table public.announcements add constraint announcements_manual_kind
  check (kind not in ('birthday', 'hire', 'anniversary'));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration'));

create table public.celebration_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  birthday_push boolean not null default false,
  hire_push boolean not null default false,
  anniversary_push boolean not null default false,
  birthday_last_on date,
  hire_last_on date,
  anniversary_last_on date
);
alter table public.celebration_settings enable row level security;
revoke all on public.celebration_settings from anon, authenticated;
grant select on public.celebration_settings to authenticated;
create policy celebration_settings_select on public.celebration_settings for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));

create function private.celebrations_for(p_tenant_id uuid, p_day date)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date)
language sql
stable
security definer
set search_path = ''
as $$
  with p as (
    select e.id, e.first_name, e.last_name, e.avatar_path, e.hire_date, coalesce(e.title, po.name) as position_name,
      d.name as department_name, ep.birth_date
    from public.employees e
    join public.positions po on po.id = e.position_id
    join public.departments d on d.id = po.department_id
    left join public.employee_personal ep on ep.employee_id = e.id
    where e.tenant_id = p_tenant_id and e.status in ('active', 'on_leave')
  ),
  same_day as (
    -- a 29 February date is celebrated on 28 February in common years
    select p.*,
      (select case when to_char(x, 'MMDD') = '0229' and to_char(p_day, 'MMDD') = '0228'
        and not (extract(year from p_day)::int % 4 = 0 and (extract(year from p_day)::int % 100 <> 0 or extract(year from p_day)::int % 400 = 0))
        then true else to_char(x, 'MMDD') = to_char(p_day, 'MMDD') end from (select p.birth_date as x) q) as birthday_today,
      (select case when to_char(x, 'MMDD') = '0229' and to_char(p_day, 'MMDD') = '0228'
        and not (extract(year from p_day)::int % 4 = 0 and (extract(year from p_day)::int % 100 <> 0 or extract(year from p_day)::int % 400 = 0))
        then true else to_char(x, 'MMDD') = to_char(p_day, 'MMDD') end from (select p.hire_date as x) q) as anniversary_today
    from p
  )
  select s.id, 'birthday', s.first_name, s.last_name, s.avatar_path, s.position_name, s.department_name, null::int, p_day
  from same_day s where s.birthday_today
  union all
  select s.id, 'hire', s.first_name, s.last_name, s.avatar_path, s.position_name, s.department_name, null::int, s.hire_date
  from same_day s where s.hire_date <= p_day and p_day - s.hire_date <= 6
  union all
  select s.id, 'anniversary', s.first_name, s.last_name, s.avatar_path, s.position_name, s.department_name,
    extract(year from p_day)::int - extract(year from s.hire_date)::int, p_day
  from same_day s
  where s.anniversary_today and extract(year from p_day)::int - extract(year from s.hire_date)::int >= 1
$$;

create function private.my_celebrations(p_tenant_id uuid)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
      and t.status in ('trial', 'active')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select * from private.celebrations_for(p_tenant_id, (now() at time zone 'Europe/Istanbul')::date)
  order by kind, first_name, last_name;
end
$$;

create function public.celebrations(p_tenant_id uuid)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_celebrations(p_tenant_id) $$;

create function private.set_celebration_settings(p_tenant_id uuid, p_birthday boolean, p_hire boolean, p_anniversary boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.celebration_settings (tenant_id, birthday_push, hire_push, anniversary_push)
  values (p_tenant_id, coalesce(p_birthday, false), coalesce(p_hire, false), coalesce(p_anniversary, false))
  on conflict (tenant_id) do update set birthday_push = excluded.birthday_push, hire_push = excluded.hire_push,
    anniversary_push = excluded.anniversary_push;
end
$$;
create function public.set_celebration_settings(p_tenant_id uuid, p_birthday boolean, p_hire boolean, p_anniversary boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_celebration_settings(p_tenant_id, p_birthday, p_hire, p_anniversary) $$;

create function private.run_celebrations(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Istanbul';
  v_day date := v_local::date;
  s public.celebration_settings;
  k text;
  v_push boolean;
  v_last date;
  v_n int;
  v_total int := 0;
begin
  if v_local::time < time '09:00' then
    return 0;
  end if;
  for s in select cs.* from public.celebration_settings cs join public.tenants t on t.id = cs.tenant_id
    where t.status in ('trial', 'active') for update of cs skip locked loop
    foreach k in array array['birthday', 'hire', 'anniversary'] loop
      v_push := case k when 'birthday' then s.birthday_push when 'hire' then s.hire_push else s.anniversary_push end;
      v_last := case k when 'birthday' then s.birthday_last_on when 'hire' then s.hire_last_on else s.anniversary_last_on end;
      continue when not v_push or v_last = v_day;
      select count(*) into v_n from private.celebrations_for(s.tenant_id, v_day) c where c.kind = k;
      if v_n > 0 then
        insert into public.notifications (tenant_id, employee_id, kind, data)
        select s.tenant_id, e.id, 'celebration', jsonb_build_object('title', k, 'celebration', k, 'count', v_n)
        from public.employees e
        where e.tenant_id = s.tenant_id and e.status <> 'left'
          and e.id not in (select c.employee_id from private.celebrations_for(s.tenant_id, v_day) c where c.kind = k);
        get diagnostics v_n = row_count;
        v_total := v_total + v_n;
      end if;
      update public.celebration_settings set
        birthday_last_on = case when k = 'birthday' then v_day else birthday_last_on end,
        hire_last_on = case when k = 'hire' then v_day else hire_last_on end,
        anniversary_last_on = case when k = 'anniversary' then v_day else anniversary_last_on end
      where tenant_id = s.tenant_id;
    end loop;
  end loop;
  return v_total;
end
$$;

-- Avatars of today's celebrated people are readable by the firm's people (nothing else is opened up).
create function private.avatar_celebrated_today(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees me
      where me.user_id = (select auth.uid()) and me.tenant_id = private.avatar_tenant(p_name) and me.status <> 'left')
    and exists (select 1 from public.employees e
      where e.avatar_path = p_name
        and exists (select 1 from private.celebrations_for(e.tenant_id, (now() at time zone 'Europe/Istanbul')::date) c
          where c.employee_id = e.id))
$$;
grant execute on function private.avatar_celebrated_today(text) to authenticated;
create policy "colleagues read celebrated avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.avatar_celebrated_today(name));

revoke all on function private.celebrations_for(uuid, date), private.my_celebrations(uuid),
  private.set_celebration_settings(uuid, boolean, boolean, boolean), private.run_celebrations(timestamptz),
  public.celebrations(uuid), public.set_celebration_settings(uuid, boolean, boolean, boolean)
  from public, anon, authenticated;
grant execute on function private.my_celebrations(uuid), private.set_celebration_settings(uuid, boolean, boolean, boolean),
  public.celebrations(uuid), public.set_celebration_settings(uuid, boolean, boolean, boolean) to authenticated;

select cron.schedule('celebrations', '*/30 * * * *', 'select private.run_celebrations()');
