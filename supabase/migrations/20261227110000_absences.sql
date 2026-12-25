-- Absences HR records by hand (no time clock): a day not worked, a late arrival, an early leave. No free note, so no
-- health detail can end up here.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create table public.absences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('no_show', 'late', 'left_early')),
  on_date date not null,
  ends_on date not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check (ends_on >= on_date and ends_on - on_date < 366),
  check (kind = 'no_show' or ends_on = on_date),
  unique (employee_id, on_date, kind)
);
create index absences_tenant on public.absences (tenant_id, on_date);
alter table public.absences enable row level security;
revoke all on public.absences from anon, authenticated;
grant select, delete on public.absences to authenticated;
grant insert (tenant_id, employee_id, kind, on_date, ends_on) on public.absences to authenticated;
grant all on public.absences to service_role;
create policy absences_read on public.absences for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.leave.view') or private.is_my_employee(employee_id));
create policy absences_add on public.absences for insert to authenticated
  with check (private.can_on_employee(employee_id, 'employees.leave.edit'));
create policy absences_remove on public.absences for delete to authenticated
  using (private.can_on_employee(employee_id, 'employees.leave.edit'));
create trigger audit_absences after insert or update or delete on public.absences
  for each row execute function private.write_audit_log_redacted();

-- Invoker: the policies above and those of the joined tables decide what is seen.
create function public.absence_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, kind text, from_date date, to_date date)
language sql stable security invoker set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, a.kind, a.on_date, a.ends_on
  from public.absences a
  join public.employees e on e.id = a.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where a.tenant_id = p_tenant_id and a.on_date <= p_to and a.ends_on >= p_from
  order by a.on_date, e.first_name, e.last_name
  limit 2000
$$;
revoke all on function public.absence_report(uuid, date, date) from public, anon;
grant execute on function public.absence_report(uuid, date, date) to authenticated;

alter table public.saved_reports drop constraint saved_reports_report_check;
alter table public.saved_reports add constraint saved_reports_report_check check (report in
  ('personel', 'avans', 'izin', 'izin-kullanim', 'devamsizlik', 'tutar', 'butce', 'zimmet', 'evrak'));
alter table public.saved_reports drop constraint saved_reports_period;
alter table public.saved_reports add constraint saved_reports_period
  check ((period is not null) = (report in ('izin-kullanim', 'devamsizlik', 'tutar', 'butce')));
select pg_temp.patch('private.run_scheduled_reports(date)', $a$when 'izin' then 'employees.leave.view'$a$,
  $b$when 'izin' then 'employees.leave.view'
        when 'devamsizlik' then 'employees.leave.view'$b$);
select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    'positions', (select$a$,
  $b$    'absences', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no, 'kind', ab.kind,
        'from', ab.on_date, 'to', ab.ends_on) order by ab.on_date)
      from public.absences ab join public.employees e on e.id = ab.employee_id where ab.tenant_id = p_tenant_id),
    'positions', (select$b$);
