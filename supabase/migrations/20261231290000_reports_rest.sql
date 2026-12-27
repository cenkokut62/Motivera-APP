-- The last nine reports (doc §10): requests, approval times, process tasks, announcement reading, survey
-- participation, policy confirmations, training records, performance, discipline.
-- Each function checks its report's permission itself. Training and discipline rows are limited to the people the
-- caller may see; the others are firm-wide under their own permission.
-- No report returns a request's form values, an approval comment, a survey answer or a person's participation,
-- or any discipline text.

create function private.request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, flow_name text, state text, started_at timestamptz, ended_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select r.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name,
    case when r.status = 'completed' then r.outcome when r.status in ('running', 'waiting') then 'waiting'
      else r.status end,
    r.started_at, r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  -- Requests people opened; a sub-flow and an automatic run are not one.
  where r.tenant_id = p_tenant_id and r.trigger = 'form' and r.parent_run_id is null and (private.support_session_id(p_tenant_id) is null or not private.support_hides_run(r.id))
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul';
end
$$;
create function public.request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, flow_name text, state text, started_at timestamptz, ended_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.request_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.request_report(uuid, date, date), public.request_report(uuid, date, date) from public, anon, authenticated;
grant execute on function private.request_report(uuid, date, date), public.request_report(uuid, date, date) to authenticated;

create function private.approval_time_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, flow_name text, requester_name text, state text, asked_at timestamptz, decided_at timestamptz, hours numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.flow_name, x.requester_name, x.state, x.created_at, x.decided_at,
    -- Calendar hours. An automatic, passed-on or dropped step says nothing about how fast a person decides.
    case when x.state in ('approved', 'rejected', 'waiting')
      then round((extract(epoch from coalesce(x.decided_at, now()) - x.created_at) / 3600)::numeric, 1) end
  from (
    select a.id, a.approver_employee_id, a.created_at, a.decided_at, f.name as flow_name,
      s.first_name || ' ' || s.last_name as requester_name,
      case when a.auto then 'auto'
        when a.status = 'pending' then case when r.status in ('running', 'waiting') then 'waiting' else 'cancelled' end
        else a.status end as state
    from public.flow_approvals a
    join public.flow_runs r on r.id = a.run_id
    join public.flow_versions v on v.id = r.flow_version_id
    join public.flows f on f.id = v.flow_id
    left join public.employees s on s.id = r.subject_employee_id
    where a.tenant_id = p_tenant_id and r.trigger in ('form', 'sub') and (private.support_session_id(p_tenant_id) is null or not private.support_hides_run(r.id))
      and a.created_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and a.created_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  ) x
  join public.employees e on e.id = x.approver_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id;
end
$$;
create function public.approval_time_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, flow_name text, requester_name text, state text, asked_at timestamptz, decided_at timestamptz, hours numeric)
language sql stable security invoker set search_path = ''
as $$ select * from private.approval_time_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.approval_time_report(uuid, date, date), public.approval_time_report(uuid, date, date) from public, anon, authenticated;
grant execute on function private.approval_time_report(uuid, date, date), public.approval_time_report(uuid, date, date) to authenticated;

create function private.checklist_task_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, title text, who text, owner_name text, state text, due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select t.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, r.kind, t.title, t.who, o.first_name || ' ' || o.last_name,
    case when private.checklist_task_done(t, r.employee_id) then 'done'
      when r.status = 'closed' then 'not_done'
      when t.due_on < (now() at time zone 'Europe/Istanbul')::date then 'overdue'
      else 'open' end,
    t.due_on
  from public.checklist_runs r
  join public.checklist_tasks t on t.run_id = r.id
  join public.employees e on e.id = r.employee_id
  left join public.employees o on o.id = t.assignee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  -- The same window as the screen: open lists, and those closed in the last 60 days.
  where r.tenant_id = p_tenant_id and (r.status = 'open' or r.closed_at > now() - interval '60 days');
end
$$;
create function public.checklist_task_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, title text, who text, owner_name text, state text, due_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.checklist_task_report(p_tenant_id) $$;
revoke all on function private.checklist_task_report(uuid), public.checklist_task_report(uuid) from public, anon, authenticated;
grant execute on function private.checklist_task_report(uuid), public.checklist_task_report(uuid) to authenticated;

create function private.announcement_read_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id text, title text, published_on date, employee_id uuid, employee_no text, full_name text, department text, state text, read_at timestamptz, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select a.id || ':' || e.id, a.title, (a.published_at at time zone 'Europe/Istanbul')::date, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name,
    -- Someone who joined the audience after publication is not counted in the read rate.
    case when coalesce(c.late, true) then 'late' when c.acked_at is not null then 'acked'
      when c.read_at is not null then 'read' else 'unread' end,
    c.read_at, c.acked_at
  from public.announcements a
  join public.employees e on e.tenant_id = a.tenant_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.announcement_recipients c on c.announcement_id = a.id and c.employee_id = e.id
  where a.tenant_id = p_tenant_id and a.status in ('published', 'archived') and a.published_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and a.published_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
    and (c.employee_id is not null
      or (a.status = 'published' and e.status <> 'left' and private.announcement_matches(a, e)));
end
$$;
create function public.announcement_read_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id text, title text, published_on date, employee_id uuid, employee_no text, full_name text, department text, state text, read_at timestamptz, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.announcement_read_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.announcement_read_report(uuid, date, date), public.announcement_read_report(uuid, date, date) from public, anon, authenticated;
grant execute on function private.announcement_read_report(uuid, date, date), public.announcement_read_report(uuid, date, date) to authenticated;

create function private.survey_participation_report(p_tenant_id uuid)
returns table (id text, title text, opened_on date, department text, asked integer, answered integer, rate numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'surveys.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  with s as (
    select q.id, q.title, q.opened_on, private.survey_summary(q.id) -> 'departments' as shown,
      (select count(*)::int from private.survey_participants x where x.survey_id = q.id) as asked,
      (select count(*)::int from private.survey_participants x where x.survey_id = q.id and x.answered) as answered
    from private.surveys q
    -- A running new-hire survey says nothing: each answer would point at one person.
    where q.tenant_id = p_tenant_id and q.status in ('open', 'closed') and not (q.repeat = 'hire' and q.status = 'open')
  ),
  -- Departments only as the results screen shows them (closed, five or more, nothing to work out by subtraction).
  -- Two departments of the same name are one line, as the summary names them.
  dept as (
    select g.id, g.name, g.answered,
      (select count(*)::int from private.survey_participants x
        join public.employees e on e.id = x.employee_id
        join public.positions p on p.id = e.position_id
        join public.departments d on d.id = p.department_id
        where x.survey_id = g.id and d.name = g.name) as asked
    from (select s.id, j.v ->> 'name' as name, sum((j.v ->> 'responses')::int)::int as answered
      from s cross join lateral jsonb_array_elements(coalesce(s.shown, '[]'::jsonb)) j(v)
      group by 1, 2) g
  ),
  line as (
    select dept.id, dept.name, dept.asked, dept.answered from dept
    union all
    -- Everyone else together.
    select s.id, null, greatest(s.asked - coalesce(sum(dept.asked), 0), 0)::int,
      greatest(s.answered - coalesce(sum(dept.answered), 0), 0)::int
    from s left join dept on dept.id = s.id
    group by s.id, s.asked, s.answered
  )
  select s.id || ':' || coalesce(line.name, ''), s.title, s.opened_on, line.name, line.asked, line.answered,
    least(round(100.0 * line.answered / nullif(line.asked, 0), 0), 100)
  from line join s on s.id = line.id
  where line.asked > 0 or line.answered > 0;
end
$$;
create function public.survey_participation_report(p_tenant_id uuid)
returns table (id text, title text, opened_on date, department text, asked integer, answered integer, rate numeric)
language sql stable security invoker set search_path = ''
as $$ select * from private.survey_participation_report(p_tenant_id) $$;
revoke all on function private.survey_participation_report(uuid), public.survey_participation_report(uuid) from public, anon, authenticated;
grant execute on function private.survey_participation_report(uuid), public.survey_participation_report(uuid) to authenticated;

create function private.policy_ack_overview(p_tenant_id uuid)
returns table (id text, title text, version integer, employee_id uuid, employee_no text, full_name text, department text, state text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'policies.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select q.id || ':' || e.id, q.name, v.version, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name,
    case when k.acked_at is null then 'waiting' else 'acked' end, k.acked_at
  from public.policies q
  join public.policy_versions v on v.policy_id = q.id and v.status = 'published'
  join public.employees e on e.tenant_id = q.tenant_id and e.status <> 'left'
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.policy_acks k on k.policy_id = q.id and k.version = v.version and k.employee_id = e.id
  where q.tenant_id = p_tenant_id and q.require_ack;
end
$$;
create function public.policy_ack_overview(p_tenant_id uuid)
returns table (id text, title text, version integer, employee_id uuid, employee_no text, full_name text, department text, state text, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.policy_ack_overview(p_tenant_id) $$;
revoke all on function private.policy_ack_overview(uuid), public.policy_ack_overview(uuid) from public, anon, authenticated;
grant execute on function private.policy_ack_overview(uuid), public.policy_ack_overview(uuid) to authenticated;

create function private.training_record_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, training text, completed_on date, expires_on date, validity text)
language sql
stable
security definer
set search_path = ''
as $$
  -- The latest record of each person and training.
  with x as (
    select distinct on (r.employee_id, r.training_id) r.id, r.employee_id, r.training_id, r.completed_on, r.expires_on
    from public.training_records r
    where r.tenant_id = p_tenant_id
    order by r.employee_id, r.training_id, r.completed_on desc, r.created_at desc
  )
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, t.name, x.completed_on, x.expires_on,
    case when x.expires_on is null then 'none'
      when x.expires_on < (now() at time zone 'Europe/Istanbul')::date then 'expired'
      when x.expires_on <= (now() at time zone 'Europe/Istanbul')::date + 30 then 'expiring'
      else 'valid' end
  from x
  join public.trainings t on t.id = x.training_id
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where e.status <> 'left' and private.tenant_has_feature(p_tenant_id, 'reports')
    and private.can_on_employee(e.id, 'employees.training.view')
$$;
create function public.training_record_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, training text, completed_on date, expires_on date, validity text)
language sql stable security invoker set search_path = ''
as $$ select * from private.training_record_report(p_tenant_id) $$;
revoke all on function private.training_record_report(uuid), public.training_record_report(uuid) from public, anon, authenticated;
grant execute on function private.training_record_report(uuid), public.training_record_report(uuid) to authenticated;

create function private.performance_report(p_tenant_id uuid)
returns table (id text, period text, stage text, employee_id uuid, employee_no text, full_name text, department text, manager_name text, score numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'performance.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select x.period_id || ':' || x.employee_id, q.name, q.stage, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name,
    m.first_name || ' ' || m.last_name,
    -- As on the performance screen: one's own score only once shared, a direct report's from calibration on.
    case when x.employee_id = private.perf_me(p_tenant_id) then
        case when q.stage = 'shared' then coalesce(x.calibrated_score, x.computed_score) end
      when x.manager_employee_id = private.perf_me(p_tenant_id) then
        case when q.stage in ('calibration', 'shared') then coalesce(x.calibrated_score, x.computed_score) end
      else coalesce(x.calibrated_score, x.computed_score) end
  from private.perf_participants x
  join private.perf_periods q on q.id = x.period_id
  join public.employees e on e.id = x.employee_id
  left join public.employees m on m.id = x.manager_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where q.tenant_id = p_tenant_id;
end
$$;
create function public.performance_report(p_tenant_id uuid)
returns table (id text, period text, stage text, employee_id uuid, employee_no text, full_name text, department text, manager_name text, score numeric)
language sql stable security invoker set search_path = ''
as $$ select * from private.performance_report(p_tenant_id) $$;
revoke all on function private.performance_report(uuid), public.performance_report(uuid) from public, anon, authenticated;
grant execute on function private.performance_report(uuid), public.performance_report(uuid) to authenticated;

create function private.discipline_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, stage text, kind text, incident_on date, decided_on date, served_on date)
language sql
stable
security definer
set search_path = ''
as $$
  with x as (
    select c.id, c.employee_id, c.status as stage, c.kind, c.incident_on, c.decided_on, c.served_on
    from private.discipline_cases c
    where c.tenant_id = p_tenant_id
    union all
    -- Records entered by hand, not the ones a case above produced.
    select r.id, r.employee_id, 'recorded', r.kind, null, r.issued_on, null
    from public.employee_discipline r
    where r.tenant_id = p_tenant_id
      and not exists (select 1 from private.discipline_cases c where c.record_id = r.id)
  )
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.stage, x.kind, x.incident_on, x.decided_on, x.served_on
  from x
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where private.tenant_has_feature(p_tenant_id, 'reports')
    and private.can_on_employee(e.id, 'employees.discipline.view') and not private.is_my_employee(e.id)
$$;
create function public.discipline_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, stage text, kind text, incident_on date, decided_on date, served_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.discipline_report(p_tenant_id) $$;
revoke all on function private.discipline_report(uuid), public.discipline_report(uuid) from public, anon, authenticated;
grant execute on function private.discipline_report(uuid), public.discipline_report(uuid) to authenticated;

create or replace function private.report_permission(p_report text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_report
    when 'personel' then 'employees.view'
    when 'hareket' then 'employees.view'
    when 'belge' then 'employees.documents.view'
    when 'sertifika' then 'employees.view'
    when 'gunler' then 'employees.view'
    when 'kadro' then 'employees.view'
    when 'izin' then 'employees.leave.view'
    when 'izin-kullanim' then 'employees.leave.view'
    when 'devamsizlik' then 'employees.leave.view'
    when 'avans' then 'advances.view'
    when 'taksit' then 'advances.view'
    when 'tutar' then 'flows.view'
    when 'butce' then 'org.edit'
    when 'zimmet' then 'assets.manage'
    when 'zimmet-gecmis' then 'assets.manage'
    when 'evrak' then 'documents.manage'
    when 'kullanici' then 'members.view'
    when 'talep' then 'flows.view'
    when 'onay' then 'flows.view'
    when 'gorev' then 'checklists.manage'
    when 'duyuru' then 'announcements.manage'
    when 'anket' then 'surveys.manage'
    when 'yonetmelik' then 'policies.manage'
    when 'egitim' then 'employees.training.view'
    when 'performans' then 'performance.manage'
    when 'disiplin' then 'employees.discipline.view' end
$$;

alter table public.saved_reports drop constraint saved_reports_report_check;
alter table public.saved_reports add constraint saved_reports_report_check check (report in ('personel', 'hareket', 'belge', 'sertifika', 'gunler', 'kadro', 'izin', 'izin-kullanim', 'devamsizlik',
  'avans', 'taksit', 'tutar', 'butce', 'zimmet', 'zimmet-gecmis', 'evrak', 'kullanici', 'talep', 'onay', 'gorev', 'duyuru', 'anket', 'yonetmelik', 'egitim', 'performans', 'disiplin'));
alter table public.saved_reports drop constraint saved_reports_period;
alter table public.saved_reports add constraint saved_reports_period check ((period is not null)
  = (report in ('hareket', 'izin-kullanim', 'devamsizlik', 'tutar', 'butce', 'zimmet-gecmis', 'talep', 'onay', 'duyuru')));
