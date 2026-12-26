-- Data of the redesigned start page. Both functions only gain keys; what they returned before is unchanged.
-- * overview(): people with ids for the avatar groups, and the totals behind the completion rings.
-- * overview_charts(): monthly requests, joiners and leavers, people away per day, announcement read counts.
-- * asset_leavers(): new, the assets still with people who left.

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
  if v_me is null and not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id) and not exists (
      select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_me is not null then
    v_me_json := private.waiting_for(p_tenant_id, v_me);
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

  -- The same people with their ids, for the avatar groups. can_open: whether their card opens for the caller.
  if v_me is not null then
    v_firm := v_firm || jsonb_build_object(
      'away', coalesce((select jsonb_agg(jsonb_build_object('id', x.employee_id, 'name', x.full_name,
          'can_open', private.can_on_employee(x.employee_id, 'employees.view')) order by x.full_name) from (
        select distinct c.employee_id, c.full_name from private.leave_calendar(p_tenant_id, v_today, v_today) c
        where not c.pending order by c.full_name limit 8) x), '[]'::jsonb),
      'away_total', (select count(distinct c.employee_id) from private.leave_calendar(p_tenant_id, v_today, v_today) c
        where not c.pending),
      -- "hire" covers the last seven days, the other two today (private.celebrations_for).
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', c.employee_id,
          'name', c.first_name || ' ' || c.last_name, 'kind', c.kind,
          'can_open', private.can_on_employee(c.employee_id, 'employees.view'))
          order by c.kind, c.first_name, c.last_name) from private.my_celebrations(p_tenant_id) c), '[]'::jsonb));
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
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id)),
      -- The whole of which documents_unconfirmed is the missing part.
      'documents_required', (select count(*) from public.employees e
        join public.company_documents d on d.tenant_id = e.tenant_id and d.status = 'active' and d.requires_ack
        where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
          and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))));
  end if;
  if private.has_permission(p_tenant_id, 'checklists.manage') then
    v_firm := v_firm || jsonb_build_object(
      'checklists_open', (select count(*) from public.checklist_runs r
        where r.tenant_id = p_tenant_id and r.status = 'open'),
      'checklists_overdue', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
        where t.tenant_id = p_tenant_id and t.due_on < v_today and not private.checklist_task_done(t, r.employee_id)),
      'checklist_tasks', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open' where t.tenant_id = p_tenant_id),
      'checklist_done', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
        where t.tenant_id = p_tenant_id and private.checklist_task_done(t, r.employee_id)));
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

create or replace function private.overview_charts(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_month date := date_trunc('month', (now() at time zone 'Europe/Istanbul'))::date;
  v_week date := date_trunc('week', (now() at time zone 'Europe/Istanbul'))::date;
  v jsonb := '{}';
begin
  select e.id into v_me from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me is null and not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id) and not exists (
      select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Both follow the card scope: a manager with a scoped role counts their own people.
  if private.has_permission_somewhere(p_tenant_id, 'employees.view') then
    with seen as materialized (
      select e.hire_date, e.leave_date, e.status, e.position_id from public.employees e
      where e.tenant_id = p_tenant_id and private.can_on_employee(e.id, 'employees.view')
    )
    select v || jsonb_build_object(
      'headcount', (
        select jsonb_agg(jsonb_build_object('month', m.month, 'total', (
          select count(*) from seen s where s.hire_date <= m.until
            and (s.leave_date > m.until or (s.leave_date is null and s.status <> 'left')))) order by m.month)
        from (
          select g::date as month, least((g + interval '1 month - 1 day')::date, v_today) as until
          from generate_series(v_month - interval '11 months', v_month, interval '1 month') g
        ) m),
      'departments', (
        select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n) order by x.n desc, x.name), '[]')
        from (
          select d.name, count(*) n from seen s
          join public.positions p on p.id = s.position_id
          join public.departments d on d.id = p.department_id
          where s.status <> 'left'
          group by d.name order by count(*) desc, d.name limit 8
        ) x),
      -- Everyone counted, so that what the eight departments leave out can be shown as "other".
      'departments_total', (select count(*) from seen s where s.status <> 'left'),
      'moves', (
        select jsonb_agg(jsonb_build_object('month', m.month,
          'joined', (select count(*) from seen s where s.hire_date between m.month and m.until),
          'left', (select count(*) from seen s where s.leave_date between m.month and m.until)) order by m.month)
        from (
          select g::date as month, least((g + interval '1 month - 1 day')::date, v_today) as until
          from generate_series(v_month - interval '11 months', v_month, interval '1 month') g
        ) m))
    into v;
  end if;

  if private.has_permission(p_tenant_id, 'flows.view') then
    v := v || jsonb_build_object('requests', (
      select jsonb_agg(jsonb_build_object('week', w.week,
        'approved', coalesce(c.approved, 0), 'waiting', coalesce(c.waiting, 0), 'rejected', coalesce(c.rejected, 0))
        order by w.week)
      from (select g::date as week from generate_series(v_week - interval '7 weeks', v_week, interval '1 week') g) w
      left join (
        select date_trunc('week', r.started_at at time zone 'Europe/Istanbul')::date as week,
          count(*) filter (where r.status = 'completed' and r.outcome in ('approved', 'completed')) approved,
          count(*) filter (where r.status in ('running', 'waiting')) waiting,
          count(*) filter (where r.outcome = 'rejected') rejected
        from public.flow_runs r
        where r.tenant_id = p_tenant_id and r.started_at >= (v_week - 49)::timestamp at time zone 'Europe/Istanbul'
        group by 1
      ) c using (week)));
  end if;

  if private.has_permission(p_tenant_id, 'flows.view') then
    v := v || jsonb_build_object('requests_monthly', (
      select jsonb_agg(jsonb_build_object('month', m.month,
        'approved', coalesce(c.approved, 0), 'waiting', coalesce(c.waiting, 0), 'rejected', coalesce(c.rejected, 0))
        order by m.month)
      from (select g::date as month from generate_series(v_month - interval '11 months', v_month, interval '1 month') g) m
      left join (
        select date_trunc('month', r.started_at at time zone 'Europe/Istanbul')::date as month,
          count(*) filter (where r.status = 'completed' and r.outcome in ('approved', 'completed')) approved,
          count(*) filter (where r.status in ('running', 'waiting')) waiting,
          count(*) filter (where r.outcome = 'rejected') rejected
        from public.flow_runs r
        where r.tenant_id = p_tenant_id
          and r.started_at >= (v_month - interval '11 months') at time zone 'Europe/Istanbul'
        group by 1
      ) c using (month)));
  end if;

  -- Approved leave in working days, as the flow counted them, in the month the leave starts.
  if private.tenant_has_feature(p_tenant_id, 'leave')
    and private.has_permission_somewhere(p_tenant_id, 'employees.leave.view') then
    v := v || jsonb_build_object('leave', (
      with taken as (
        select date_trunc('month', private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'from'))::date
            as month,
          (select (r.context -> 'vars' ->> k.key)::numeric from jsonb_each_text(n.node -> 'fields') k
            where k.value = 'days' and jsonb_typeof(r.context -> 'vars' -> k.key) = 'number' limit 1) as days
        from public.flow_runs r
        join public.flow_versions f on f.id = r.flow_version_id
        cross join lateral (
          select jsonb_path_query_first(f.definition, '$.nodes.* ? (@.type == "read" && @.source == "leave")') as node) n
        where r.tenant_id = p_tenant_id and r.status = 'completed' and r.outcome = 'approved' and n.node is not null
          -- A leave that started in these months was asked for at most a year before them.
          and r.started_at > now() - interval '2 years'
          and private.can_on_employee(r.subject_employee_id, 'employees.leave.view')
      )
      select jsonb_agg(jsonb_build_object('month', m.month,
        'days', (select coalesce(sum(t.days), 0) from taken t where t.month = m.month)) order by m.month)
      from (select g::date as month from generate_series(v_month - interval '11 months', v_month, interval '1 month') g) m));
  end if;

  if v_me is not null and private.tenant_has_feature(p_tenant_id, 'leave') then
    -- leave_calendar already limits who is seen.
    v := v || jsonb_build_object('upcoming', (
      select coalesce(jsonb_agg(jsonb_build_object('name', x.full_name, 'from', x.from_date, 'to', x.to_date)
        order by x.from_date, x.full_name), '[]')
      from (
        select c.full_name, c.from_date, c.to_date
        from private.leave_calendar(p_tenant_id, v_today + 1, v_today + 14) c
        where not c.pending and c.from_date > v_today
        order by c.from_date, c.full_name limit 6
      ) x));
    -- People away on each of the next fourteen days, as far as the calendar shows them to the caller.
    v := v || jsonb_build_object('away_days', (
      with c as materialized (
        select c.employee_id, c.from_date, c.to_date
        from private.leave_calendar(p_tenant_id, v_today, v_today + 13) c where not c.pending
      )
      select jsonb_agg(jsonb_build_object('date', d.day,
        'count', (select count(distinct c.employee_id) from c where d.day between c.from_date and c.to_date))
        order by d.day)
      from (select g::date as day from generate_series(v_today, v_today + 13, interval '1 day') g) d));
  end if;

  if v_me is not null and private.tenant_has_feature(p_tenant_id, 'announcements') then
    v := v || jsonb_build_object('announcements', (
      -- Who has read is told only to those who may open the report (announcements.manage).
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title,
        'at', (a.published_at at time zone 'Europe/Istanbul')::date)
        || case when private.has_permission(p_tenant_id, 'announcements.manage') then (
          select jsonb_build_object('read', count(r.read_at), 'total', count(*))
          from public.announcement_recipients r where r.announcement_id = a.id) else '{}'::jsonb end
        order by a.published_at desc), '[]')
      from (select * from private.my_announcements(p_tenant_id) order by published_at desc limit 4) a));
  end if;
  return v;
end
$$;

-- Which open handovers are with somebody who has left. assets.manage alone cannot read those employee cards,
-- so the zimmet page cannot work it out itself; same predicate as overview().firm.assets_with_leavers.
create function private.asset_leavers(p_tenant_id uuid)
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_permission(p_tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.asset_id from public.asset_assignments s
  join public.employees e on e.id = s.employee_id
  where s.tenant_id = p_tenant_id and s.returned_at is null and e.status = 'left';
end
$$;
create function public.asset_leavers(p_tenant_id uuid)
returns setof uuid language sql stable security invoker set search_path = ''
as $$ select private.asset_leavers(p_tenant_id) $$;
revoke all on function private.asset_leavers(uuid), public.asset_leavers(uuid) from public, anon;
grant execute on function private.asset_leavers(uuid), public.asset_leavers(uuid) to authenticated;
