-- Reports, second part: leave taken and money requests in a date range.
-- * leave_usage_report: approved requests of every flow that reads the leave source and touches the range, for people the
--   caller may see leave of (employees.leave.view, scope aware). The reason given in the form is not listed.
-- * money_request_report: requests started in the range whose form has a money field (advance, expense, the firm's own),
--   one row per money field. flows.view, which already reads these requests.
-- * Fix: employee_report and leave_report left out people without a position (the firm owner may have none).
-- * Newest first, at most 2000 rows like the other reports. Read only, no new permission.
-- * shortcut: the range is evaluated for every approved leave request of the firm; store it on the run when a firm has tens of thousands.

create or replace function private.employee_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, position_name text, manager_name text, status text,
  hire_date date, leave_date date, contract_type text, work_mode text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, p.name, m.first_name || ' ' || m.last_name,
    e.status, e.hire_date, e.leave_date, e.contract_type, e.work_mode
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.employees m on m.id = e.manager_employee_id
  where e.tenant_id = p_tenant_id and private.can_on_employee(e.id, 'employees.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create or replace function private.leave_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, hire_date date, accrued numeric, adjusted numeric,
  used numeric, balance numeric, next_accrual_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, e.hire_date, l.accrued, l.adjusted, l.used,
    l.balance, l.next_accrual_on
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  cross join lateral private.employee_leave(e.id) l
  where e.tenant_id = p_tenant_id and e.status <> 'left' and private.can_on_employee(e.id, 'employees.leave.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create function private.leave_usage_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, from_date date, to_date date,
  days numeric, approved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name, x.f, x.t,
    -- The variable the flow stored the counted working days in.
    (select (r.context -> 'vars' ->> k.key)::numeric from jsonb_each_text(n.node -> 'fields') k
      where k.value = 'days' and jsonb_typeof(r.context -> 'vars' -> k.key) = 'number' limit 1),
    r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  cross join lateral (select jsonb_path_query_first(v.definition, '$.nodes.* ? (@.type == "read" && @.source == "leave")') as node) n
  cross join lateral (select private.flow_eval(n.node -> 'range', r.context) as v) g
  cross join lateral (select private.try_date(g.v ->> 'from') as f, private.try_date(g.v ->> 'to') as t) x
  where r.tenant_id = p_tenant_id and r.status = 'completed' and r.outcome = 'approved' and n.node is not null
    and x.f <= p_to and x.t >= p_from
    and private.can_on_employee(e.id, 'employees.leave.view')
  order by x.f desc, e.first_name, e.last_name
  limit 2000
$$;

create function private.money_request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, detail text, field_label text,
  amount numeric, state text, started_at timestamptz, ended_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name,
    -- Choices made in the form, such as the expense type.
    (select string_agg(r.context -> 'input' ->> (l.v ->> 'key'), ', ')
      from jsonb_array_elements(v.definition -> 'form' -> 'fields') l(v) where l.v ->> 'type' = 'list'),
    m.v ->> 'label', (r.context -> 'input' ->> (m.v ->> 'key'))::numeric,
    case when r.status = 'completed' then r.outcome when r.status = 'running' then 'waiting' else r.status end,
    r.started_at, r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  cross join lateral jsonb_array_elements(v.definition -> 'form' -> 'fields') m(v)
  left join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where r.tenant_id = p_tenant_id and m.v ->> 'type' = 'money'
    and jsonb_typeof(r.context -> 'input' -> (m.v ->> 'key')) = 'number'
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  order by r.started_at desc
  limit 2000;
end
$$;

create function public.leave_usage_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, from_date date, to_date date,
  days numeric, approved_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.leave_usage_report(p_tenant_id, p_from, p_to) $$;
create function public.money_request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, detail text, field_label text,
  amount numeric, state text, started_at timestamptz, ended_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.money_request_report(p_tenant_id, p_from, p_to) $$;

revoke all on function private.leave_usage_report(uuid, date, date), private.money_request_report(uuid, date, date),
  public.leave_usage_report(uuid, date, date), public.money_request_report(uuid, date, date)
  from public, anon, authenticated;
grant execute on function private.leave_usage_report(uuid, date, date), private.money_request_report(uuid, date, date),
  public.leave_usage_report(uuid, date, date), public.money_request_report(uuid, date, date) to authenticated;
