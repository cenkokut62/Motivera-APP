-- Late arrivals and early leaves carry the clock time; the server counts the working time missed from the person's
-- work calendar. The leave calendar also learns the person's unit, the firm's days off and its crowding limit.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table public.absences
  add column at_time time,
  add column minutes integer,
  add column days integer,
  add constraint absences_at_time check (at_time is null or kind <> 'no_show');
grant insert (at_time) on public.absences to authenticated;

-- Stored, not derived on read: editing a calendar later must not rewrite old records.
create function private.absence_measure() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_cal public.work_calendars;
  v_at text := to_char(new.at_time, 'HH24:MI');
begin
  -- Before row-level security runs: an error below must not reveal another firm's shifts.
  if (select auth.uid()) is not null and not private.can_on_employee(new.employee_id, 'employees.leave.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  new.minutes := null;
  new.days := null;
  if new.kind = 'no_show' then
    v_cal := private.resolve_calendar(new.tenant_id,
      (select e.work_calendar_id from public.employees e where e.id = new.employee_id and e.tenant_id = new.tenant_id));
    select count(*) into new.days
    from generate_series(new.on_date::timestamp, new.ends_on::timestamp, interval '1 day') d
    where jsonb_array_length(private.calendar_day_hours(new.tenant_id, v_cal, d::date)) > 0;
    if new.days = 0 then
      raise exception 'Seçilen günlerde çalışma yok' using errcode = '22023';
    end if;
  elsif new.at_time is not null then
    new.minutes := round(60 * private.leave_work_hours(new.tenant_id, new.employee_id, new.on_date, new.on_date,
      case when new.kind = 'left_early' then v_at end, case when new.kind = 'late' then v_at end));
    if new.minutes = 0 then
      raise exception 'Bu saatte kaçırılan çalışma süresi yok' using errcode = '22023';
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.absence_measure() from public, anon, authenticated;

update public.absences a set days = (
  select count(*) from generate_series(a.on_date::timestamp, a.ends_on::timestamp, interval '1 day') d
  where jsonb_array_length(private.calendar_day_hours(a.tenant_id, private.resolve_calendar(a.tenant_id,
    (select e.work_calendar_id from public.employees e where e.id = a.employee_id)), d::date)) > 0)
where a.kind = 'no_show';

create trigger absences_measure before insert on public.absences
  for each row execute function private.absence_measure();

-- The person's shift on a day, for the form that records an absence.
create function private.employee_shift(p_employee_id uuid, p_day date)
returns table (calendar text, hours jsonb)
language sql stable security definer set search_path = ''
as $$
  select c.name, private.calendar_day_hours(e.tenant_id, c, p_day)
  from public.employees e
  left join lateral private.resolve_calendar(e.tenant_id, e.work_calendar_id) c on true
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.leave.edit')
$$;
create function public.employee_shift(p_employee_id uuid, p_day date)
returns table (calendar text, hours jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.employee_shift(p_employee_id, p_day) $$;

-- Days nobody works by the firm's default calendar, holidays and exceptions.
create function private.firm_days_off(p_tenant_id uuid, p_from date, p_to date)
returns table (day date, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_to < p_from or p_to - p_from > 93 then
    raise exception 'Tarih aralığı geçersiz' using errcode = '22023';
  end if;
  if not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id)
    and not exists (select 1 from public.employees e where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()))
  then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d::date, (select h.name from public.holidays h where h.day = d::date)
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  where jsonb_array_length(private.calendar_day_hours(p_tenant_id,
    private.resolve_calendar(p_tenant_id, null), d::date)) = 0;
end
$$;
create function public.firm_days_off(p_tenant_id uuid, p_from date, p_to date)
returns table (day date, name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.firm_days_off(p_tenant_id, p_from, p_to) $$;

-- Unit of a person whose leave days the caller may already see.
create function private.leave_department(p_employee_id uuid)
returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.name
  from public.employees e
  join public.positions p on p.id = e.position_id
  join public.departments d on d.id = p.department_id
  where e.id = p_employee_id and (private.can_on_employee(e.id, 'employees.leave.view')
    or private.is_my_employee(e.id) or private.is_my_employee(private.flow_upper(e.id)))
$$;

drop function public.leave_calendar(uuid, date, date);
create function public.leave_calendar(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_id uuid, full_name text, from_date date, to_date date, half boolean, pending boolean, run_id uuid,
  start_time text, end_time text, department_id uuid, department text)
language sql stable security invoker set search_path = ''
as $$
  select l.*, d.id, d.name
  from private.leave_calendar(p_tenant_id, p_from, p_to) l
  left join lateral private.leave_department(l.employee_id) d on true
  order by l.full_name, l.from_date
$$;

revoke all on function
  private.employee_shift(uuid, date), public.employee_shift(uuid, date),
  private.firm_days_off(uuid, date, date), public.firm_days_off(uuid, date, date),
  private.leave_department(uuid), public.leave_calendar(uuid, date, date)
  from public, anon, authenticated;
grant execute on function
  private.employee_shift(uuid, date), public.employee_shift(uuid, date),
  private.firm_days_off(uuid, date, date), public.firm_days_off(uuid, date, date),
  private.leave_department(uuid), public.leave_calendar(uuid, date, date)
  to authenticated;

-- People of one unit away on the same day before the calendar warns; null turns the warning off.
alter table public.tenants add column leave_crowd_limit smallint default 3 check (leave_crowd_limit between 2 and 100);
grant update (leave_crowd_limit) on public.tenants to authenticated;

select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$'from', ab.on_date, 'to', ab.ends_on)$a$,
  $b$'from', ab.on_date, 'to', ab.ends_on, 'time', ab.at_time, 'minutes', ab.minutes, 'days', ab.days)$b$);
