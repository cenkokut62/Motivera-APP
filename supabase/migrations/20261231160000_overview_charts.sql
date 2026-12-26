-- Charts of the two start pages. A part is missing when the caller may not see what it counts.
-- Read once per visit, so they stay out of overview() and hq_overview(), which are polled every minute.

create function private.overview_charts(p_tenant_id uuid)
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
        ) x))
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
  end if;

  if v_me is not null and private.tenant_has_feature(p_tenant_id, 'announcements') then
    v := v || jsonb_build_object('announcements', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title,
        'at', (a.published_at at time zone 'Europe/Istanbul')::date) order by a.published_at desc), '[]')
      from (select * from private.my_announcements(p_tenant_id) order by published_at desc limit 4) a));
  end if;
  return v;
end
$$;

create function public.overview_charts(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.overview_charts(p_tenant_id) $$;

create function private.hq_overview_charts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', (now() at time zone 'Europe/Istanbul'))::date;
  v_week date := date_trunc('week', (now() at time zone 'Europe/Istanbul'))::date;
  v jsonb := '{}';
begin
  if not private.is_hq() then
    raise exception 'hq only' using errcode = '42501';
  end if;

  if private.hq_has_permission('hq.tenants.view') then
    v := v || jsonb_build_object(
      'signups', (
        select jsonb_agg(jsonb_build_object('month', m.month, 'count', (
          select count(*) from public.tenants t
          where date_trunc('month', t.created_at at time zone 'Europe/Istanbul')::date = m.month)) order by m.month)
        from (select g::date as month from generate_series(v_month - interval '11 months', v_month, interval '1 month') g) m),
      'packages', (
        select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'count', x.n) order by x.n desc, x.name), '[]')
        from (
          select p.name, count(*) n from public.tenant_subscriptions s
          join public.plans p on p.id = s.plan_id
          where s.status in ('active', 'trialing', 'past_due')
          group by p.name
        ) x));
  end if;

  if private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage') then
    v := v || jsonb_build_object('support', (
      select jsonb_agg(jsonb_build_object('week', w.week,
        'opened', (select count(*) from private.support_tickets s
          where date_trunc('week', s.created_at at time zone 'Europe/Istanbul')::date = w.week),
        'closed', (select count(*) from private.support_tickets s
          where date_trunc('week', s.resolved_at at time zone 'Europe/Istanbul')::date = w.week)) order by w.week)
      from (select g::date as week from generate_series(v_week - interval '7 weeks', v_week, interval '1 week') g) w));
  end if;
  return v;
end
$$;

create function public.hq_overview_charts()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_overview_charts() $$;

revoke all on function private.overview_charts(uuid), public.overview_charts(uuid),
  private.hq_overview_charts(), public.hq_overview_charts() from public, anon, authenticated;
grant execute on function private.overview_charts(uuid), public.overview_charts(uuid),
  private.hq_overview_charts(), public.hq_overview_charts() to authenticated;
