-- Eight more reports (doc §10): hires and leavers, personnel documents, certificates, birthdays and anniversaries,
-- headcount, advance instalments, asset history, panel users.
-- Each function checks its report's permission itself. Person rows are limited to the people the caller may see,
-- except asset history and panel users, which are firm-wide under their own permission.
-- No report returns a birth date, birth year, age, leave reason, file, e-mail address or identity or pay data.

create function private.movement_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id text, employee_id uuid, employee_no text, full_name text, department text, position_name text, movement text, moved_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id || ':' || m.movement, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, p.name, m.movement, m.moved_on
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  cross join lateral (values ('hire', e.hire_date),
    ('leave', case when e.status in ('leaving', 'left') then e.leave_date end)) as m (movement, moved_on)
  where e.tenant_id = p_tenant_id and m.moved_on between p_from and p_to
    and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.view')
$$;
create function public.movement_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id text, employee_id uuid, employee_no text, full_name text, department text, position_name text, movement text, moved_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.movement_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.movement_report(uuid, date, date), public.movement_report(uuid, date, date) from public, anon, authenticated;
grant execute on function private.movement_report(uuid, date, date), public.movement_report(uuid, date, date) to authenticated;

create function private.personnel_document_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, title text, valid_until date, validity text)
language sql
stable
security definer
set search_path = ''
as $$
  -- A renewed document replaces the older one of the same kind and title.
  with x as (
    select distinct on (f.employee_id, f.kind, coalesce(f.title, ''), case when f.valid_until is null then f.id end)
      f.id, f.employee_id, f.kind, f.title, f.valid_until
    from public.employee_documents f
    where f.tenant_id = p_tenant_id
    order by f.employee_id, f.kind, coalesce(f.title, ''), case when f.valid_until is null then f.id end,
      f.valid_until desc
  )
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.kind, x.title, x.valid_until,
    case when x.valid_until is null then 'none'
      when x.valid_until < (now() at time zone 'Europe/Istanbul')::date then 'expired'
      when x.valid_until <= (now() at time zone 'Europe/Istanbul')::date + 30 then 'expiring'
      else 'valid' end
  from x
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where e.status <> 'left' and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.documents.view')
$$;
create function public.personnel_document_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, title text, valid_until date, validity text)
language sql stable security invoker set search_path = ''
as $$ select * from private.personnel_document_report(p_tenant_id) $$;
revoke all on function private.personnel_document_report(uuid), public.personnel_document_report(uuid) from public, anon, authenticated;
grant execute on function private.personnel_document_report(uuid), public.personnel_document_report(uuid) to authenticated;

create function private.certificate_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, name text, issuer text, expires_on date, validity text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.name, x.issuer, x.expires_on,
    case when x.expires_on is null then 'none'
      when x.expires_on < (now() at time zone 'Europe/Istanbul')::date then 'expired'
      when x.expires_on <= (now() at time zone 'Europe/Istanbul')::date + 30 then 'expiring'
      else 'valid' end
  from public.employee_certificates x
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where x.tenant_id = p_tenant_id and e.status <> 'left' and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.view')
$$;
create function public.certificate_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, name text, issuer text, expires_on date, validity text)
language sql stable security invoker set search_path = ''
as $$ select * from private.certificate_report(p_tenant_id) $$;
revoke all on function private.certificate_report(uuid), public.certificate_report(uuid) from public, anon, authenticated;
grant execute on function private.certificate_report(uuid), public.certificate_report(uuid) to authenticated;

create function private.special_days_report(p_tenant_id uuid)
returns table (id text, employee_id uuid, employee_no text, full_name text, department text, kind text, next_on date, years integer)
language sql
stable
security definer
set search_path = ''
as $$
  with today as (select (now() at time zone 'Europe/Istanbul')::date as d),
  days as (
    select e.id as employee_id, 'anniversary' as kind, e.hire_date as day
    from public.employees e
    where e.tenant_id = p_tenant_id and e.hire_date <= (select d from today)
    union all
    -- Birthdays need the personal data permission for that person.
    select s.employee_id, 'birthday', s.birth_date
    from public.employee_personal s
    where s.tenant_id = p_tenant_id and s.birth_date is not null
      and private.can_on_employee(s.employee_id, 'employees.personal.view')
  ),
  -- The next time the day comes round; a 29 February falls on the 28th in common years.
  x as (
    select days.employee_id, days.kind, n.next_on,
      extract(year from n.next_on)::int - extract(year from days.day)::int as years
    from days, today, lateral (
      select (days.day + make_interval(years => y))::date as next_on
      from generate_series(extract(year from today.d)::int - extract(year from days.day)::int,
        extract(year from today.d)::int - extract(year from days.day)::int + 1) y
      where (days.day + make_interval(years => y))::date >= today.d
      order by y
      limit 1
    ) n
  )
  select x.employee_id || ':' || x.kind, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.kind, x.next_on,
    case when x.kind = 'anniversary' then x.years end
  from x
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where e.status in ('active', 'on_leave') and (x.kind = 'birthday' or x.years >= 1)
    and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.view')
$$;
create function public.special_days_report(p_tenant_id uuid)
returns table (id text, employee_id uuid, employee_no text, full_name text, department text, kind text, next_on date, years integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.special_days_report(p_tenant_id) $$;
revoke all on function private.special_days_report(uuid), public.special_days_report(uuid) from public, anon, authenticated;
grant execute on function private.special_days_report(uuid), public.special_days_report(uuid) to authenticated;

create function private.headcount_report(p_tenant_id uuid)
returns table (id text, department text, position_name text, location text, people integer)
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(':', e.position_id, coalesce(e.location_id, p.location_id)), d.name, p.name, l.name, count(*)::int
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.locations l on l.id = coalesce(e.location_id, p.location_id)
  where e.tenant_id = p_tenant_id and e.status <> 'left'
    and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.view')
  group by e.position_id, coalesce(e.location_id, p.location_id), d.name, p.name, l.name
$$;
create function public.headcount_report(p_tenant_id uuid)
returns table (id text, department text, position_name text, location text, people integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.headcount_report(p_tenant_id) $$;
revoke all on function private.headcount_report(uuid), public.headcount_report(uuid) from public, anon, authenticated;
grant execute on function private.headcount_report(uuid), public.headcount_report(uuid) to authenticated;

create function private.installment_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, line text, due_on date, amount numeric, done_on date, state text)
language sql
stable
security definer
set search_path = ''
as $$
  with x as (
    -- A cancelled or closed advance owes nothing more: only what was already deducted stays.
    select i.id, i.employee_id, a.kind, 'installment' as line, i.month as due_on, i.amount, i.deducted_on as done_on,
      case when i.deducted_on is null then 'due' else 'deducted' end as state
    from public.advance_installments i
    join public.advances a on a.id = i.advance_id
    where i.tenant_id = p_tenant_id and (i.deducted_on is not null or a.status in ('approved', 'paid'))
    union all
    select s.id, s.employee_id, a.kind, 'settlement', (s.created_at at time zone 'Europe/Istanbul')::date, s.amount,
      (s.created_at at time zone 'Europe/Istanbul')::date, 'settled'
    from public.advance_settlements s
    join public.advances a on a.id = s.advance_id
    where s.tenant_id = p_tenant_id
  )
  select x.id, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, x.kind, x.line, x.due_on, x.amount, x.done_on, x.state
  from x
  join public.employees e on e.id = x.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'advances.view')
$$;
create function public.installment_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, full_name text, department text, kind text, line text, due_on date, amount numeric, done_on date, state text)
language sql stable security invoker set search_path = ''
as $$ select * from private.installment_report(p_tenant_id) $$;
revoke all on function private.installment_report(uuid), public.installment_report(uuid) from public, anon, authenticated;
grant execute on function private.installment_report(uuid), public.installment_report(uuid) to authenticated;

create function private.asset_history_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, tag text, name text, category text, employee_id uuid, employee_no text, holder_name text, department text, assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'assets.manage')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Held on any day of the range.
  return query
  select s.id, a.tag, a.name, a.category, e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name, s.assigned_at, s.confirmed_at, s.returned_at
  from public.asset_assignments s
  join public.assets a on a.id = s.asset_id
  join public.employees e on e.id = s.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where s.tenant_id = p_tenant_id and (s.assigned_at at time zone 'Europe/Istanbul')::date <= p_to
    and (s.returned_at is null or (s.returned_at at time zone 'Europe/Istanbul')::date >= p_from);
end
$$;
create function public.asset_history_report(p_tenant_id uuid, p_from date, p_to date)
returns table (id uuid, tag text, name text, category text, employee_id uuid, employee_no text, holder_name text, department text, assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.asset_history_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.asset_history_report(uuid, date, date), public.asset_history_report(uuid, date, date) from public, anon, authenticated;
grant execute on function private.asset_history_report(uuid, date, date), public.asset_history_report(uuid, date, date) to authenticated;

create function private.panel_user_report(p_tenant_id uuid)
returns table (id text, user_id uuid, employee_id uuid, employee_no text, full_name text, department text, role_name text, scope text, assigned_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'members.view')
    or not private.tenant_has_feature(p_tenant_id, 'reports') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- The owner, and whoever holds panel.access through a firm-wide role; one line per role they hold.
  return query
  with panel as (
    select distinct ra.user_id
    from public.role_assignments ra
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'panel.access'
    where ra.tenant_id = p_tenant_id and ra.scope_type = 'tenant'
  ),
  x as (
    select t.owner_user_id as user_id, 'owner'::text as id, null::text as role_name, 'tenant'::text as scope,
      null::date as assigned_on
    from public.tenants t
    where t.id = p_tenant_id and t.owner_user_id is not null
      -- An owner with a panel role is already listed under it.
      and not exists (select 1 from panel where panel.user_id = t.owner_user_id)
    union all
    select ra.user_id, ra.id::text, r.name, ra.scope_type::text, (ra.created_at at time zone 'Europe/Istanbul')::date
    from public.role_assignments ra
    join panel on panel.user_id = ra.user_id
    join public.roles r on r.id = ra.role_id
    where ra.tenant_id = p_tenant_id
  )
  select x.id, x.user_id, e.id, e.employee_no,
    coalesce(e.first_name || ' ' || e.last_name, u.full_name), d.name, x.role_name, x.scope, x.assigned_on
  from x
  left join public.employees e on e.tenant_id = p_tenant_id and e.user_id = x.user_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.user_profiles u on u.user_id = x.user_id;
end
$$;
create function public.panel_user_report(p_tenant_id uuid)
returns table (id text, user_id uuid, employee_id uuid, employee_no text, full_name text, department text, role_name text, scope text, assigned_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.panel_user_report(p_tenant_id) $$;
revoke all on function private.panel_user_report(uuid), public.panel_user_report(uuid) from public, anon, authenticated;
grant execute on function private.panel_user_report(uuid), public.panel_user_report(uuid) to authenticated;

create function private.report_permission(p_report text)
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
    when 'kullanici' then 'members.view' end
$$;
revoke all on function private.report_permission(text) from public, anon, authenticated;

alter table public.saved_reports drop constraint saved_reports_report_check;
alter table public.saved_reports add constraint saved_reports_report_check check (report in ('personel', 'hareket',
  'belge', 'sertifika', 'gunler', 'kadro', 'izin', 'izin-kullanim', 'devamsizlik', 'avans', 'taksit', 'tutar', 'butce',
  'zimmet', 'zimmet-gecmis', 'evrak', 'kullanici'));
alter table public.saved_reports drop constraint saved_reports_period;
alter table public.saved_reports add constraint saved_reports_period check ((period is not null)
  = (report in ('hareket', 'izin-kullanim', 'devamsizlik', 'tutar', 'butce', 'zimmet-gecmis')));

create or replace function private.log_report_export(p_tenant_id uuid, p_report text, p_format text, p_rows integer, p_scope text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := private.report_permission(p_report);
begin
  if v_key is null or not private.has_permission(p_tenant_id, 'panel.access')
    -- A department or location role opens the report too, so its download is logged.
    or not private.has_permission_somewhere(p_tenant_id, v_key) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.report_exports (tenant_id, user_id, report, format, row_count, scope)
  values (p_tenant_id, auth.uid(), p_report, p_format, p_rows, left(coalesce(p_scope, ''), 500));
end
$$;

create or replace function private.run_scheduled_reports(p_day date default (now() at time zone 'Europe/Istanbul')::date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with due as (
    update public.saved_reports s set last_sent_on = p_day
    from public.employees e
    where e.tenant_id = s.tenant_id and e.user_id = s.owner_id and e.status <> 'left'
      and ((s.schedule = 'weekly' and extract(isodow from p_day) = 1)
        or (s.schedule = 'monthly' and extract(day from p_day) = 1))
      and (s.last_sent_on is null or s.last_sent_on < p_day)
      and private.tenant_has_feature(s.tenant_id, 'reports')
      and private.user_has_permission(s.tenant_id, s.owner_id, 'panel.access')
      and private.user_has_permission(s.tenant_id, s.owner_id, private.report_permission(s.report))
    returning s.id, s.tenant_id, s.name, e.id as employee_id
  ), told as (
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select d.tenant_id, d.employee_id, 'report_ready', jsonb_build_object('title', d.name, 'report_id', d.id) from due d
  )
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  select d.tenant_id, 'report:' || d.id || ':' || p_day, 'email', 'report_ready',
    jsonb_build_object('employee_id', d.employee_id), jsonb_build_object('title', d.name, 'report_id', d.id)
  from due d
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
