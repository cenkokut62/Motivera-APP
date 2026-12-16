-- Working calendars and public holidays (Faz 2, PR F2.3; doc §2.4, §8.2 SLA, §14.2 step 5).
-- Decisions 2026-12-17:
-- * Public holidays of Türkiye are kept by Motivera (public.holidays, loaded here for 2026–2027,
--   later years by the Motivera team). Every firm gets them; a firm adds its own days or turns a
--   holiday into a working day with a calendar exception.
-- * A firm has several calendars ("Merkez Ofis 09–18", "Fabrika, Cumartesi yarım gün"), one of them
--   the default. An employee card may name its calendar; otherwise the default applies. With no
--   calendar at all the built-in week is Monday–Friday 09:00–18:00.
-- * Times are local to the calendar's time zone (default Europe/Istanbul, doc §2.1 "Zaman").
-- Day hours are a JSON list of ["HH:MM", "HH:MM"] intervals, sorted and not overlapping, so a lunch
-- break is two intervals. A half-day holiday (arife) ends work at 13:00.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('calendars.manage', 'calendars');
-- sync:permissions:end

create table public.holidays (
  day date primary key,
  name text not null check (length(btrim(name)) between 1 and 100),
  half_day boolean not null default false
);

create table public.work_calendars (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  is_default boolean not null default false,
  timezone text not null default 'Europe/Istanbul',
  -- ISO weekday ("1" Monday … "7" Sunday) → working intervals; a missing day is a day off.
  week jsonb not null default '{"1": [["09:00", "18:00"]], "2": [["09:00", "18:00"]], "3": [["09:00", "18:00"]],
    "4": [["09:00", "18:00"]], "5": [["09:00", "18:00"]]}',
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);
create unique index work_calendars_one_default on public.work_calendars (tenant_id) where is_default;

-- A day that differs from the week: closed (hours null) or other hours. calendar_id null applies to
-- all of the firm's calendars; a calendar's own exception wins over the firm-wide one.
create table public.calendar_exceptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  calendar_id uuid,
  day date not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  hours jsonb,
  foreign key (calendar_id, tenant_id) references public.work_calendars (id, tenant_id) on delete cascade
);
create unique index calendar_exceptions_day on public.calendar_exceptions
  (tenant_id, coalesce(calendar_id, '00000000-0000-0000-0000-000000000000'::uuid), day);
create index calendar_exceptions_calendar on public.calendar_exceptions (calendar_id, tenant_id);

alter table public.employees add column work_calendar_id uuid;
alter table public.employees add foreign key (work_calendar_id, tenant_id)
  references public.work_calendars (id, tenant_id) on delete set null (work_calendar_id);
create index employees_work_calendar on public.employees (work_calendar_id, tenant_id);
grant update (work_calendar_id) on public.employees to authenticated;

alter table public.holidays enable row level security;
alter table public.work_calendars enable row level security;
alter table public.calendar_exceptions enable row level security;
revoke all on public.holidays, public.work_calendars, public.calendar_exceptions from anon, authenticated;
grant select on public.holidays to authenticated;
grant select, insert, update, delete on public.work_calendars, public.calendar_exceptions to authenticated;

-- Holidays are the same for everyone; only migrations (Motivera) write them.
create policy "everyone reads holidays" on public.holidays for select to authenticated using (true);
-- Every member reads the firm's calendars: leave and request forms count working days.
create policy "members read calendars" on public.work_calendars for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "calendars.manage adds calendars" on public.work_calendars for insert to authenticated
  with check (private.has_permission(tenant_id, 'calendars.manage'));
create policy "calendars.manage edits calendars" on public.work_calendars for update to authenticated
  using (private.has_permission(tenant_id, 'calendars.manage'))
  with check (private.has_permission(tenant_id, 'calendars.manage'));
create policy "calendars.manage deletes calendars" on public.work_calendars for delete to authenticated
  using (private.has_permission(tenant_id, 'calendars.manage'));
create policy "members read exceptions" on public.calendar_exceptions for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "calendars.manage adds exceptions" on public.calendar_exceptions for insert to authenticated
  with check (private.has_permission(tenant_id, 'calendars.manage'));
create policy "calendars.manage edits exceptions" on public.calendar_exceptions for update to authenticated
  using (private.has_permission(tenant_id, 'calendars.manage'))
  with check (private.has_permission(tenant_id, 'calendars.manage'));
create policy "calendars.manage deletes exceptions" on public.calendar_exceptions for delete to authenticated
  using (private.has_permission(tenant_id, 'calendars.manage'));

create trigger audit_work_calendars after insert or update or delete on public.work_calendars
  for each row execute function private.write_audit_log();
create trigger audit_calendar_exceptions after insert or update or delete on public.calendar_exceptions
  for each row execute function private.write_audit_log();

-- A day's hours must be a sorted list of non-overlapping ["HH:MM", "HH:MM"] intervals.
create function private.check_day_hours(p_hours jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_x jsonb;
  v_prev text := '';
begin
  if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) > 6 then
    raise exception 'Çalışma saatleri en çok 6 aralıklı bir liste olmalı' using errcode = '22023';
  end if;
  for v_x in select value from jsonb_array_elements(p_hours) loop
    if jsonb_typeof(v_x) <> 'array' or jsonb_array_length(v_x) <> 2
      or coalesce(v_x ->> 0, '') !~ '^([01]\d|2[0-3]):[0-5]\d$'
      or coalesce(v_x ->> 1, '') !~ '^([01]\d|2[0-3]):[0-5]\d$|^24:00$'
      or v_x ->> 0 >= v_x ->> 1 or v_x ->> 0 < v_prev then
      raise exception 'Çalışma saatleri sıralı ve çakışmayan "SS:DD" aralıkları olmalı' using errcode = '22023';
    end if;
    v_prev := v_x ->> 1;
  end loop;
end
$$;

create function private.check_work_calendar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_day record;
begin
  begin
    perform now() at time zone new.timezone;
  exception when invalid_parameter_value then
    raise exception 'Saat dilimi tanınmıyor: %', new.timezone using errcode = '22023';
  end;
  if jsonb_typeof(new.week) <> 'object' then
    raise exception 'Haftalık program geçersiz' using errcode = '22023';
  end if;
  for v_day in select key, value from jsonb_each(new.week) loop
    if v_day.key not in ('1', '2', '3', '4', '5', '6', '7') then
      raise exception 'Haftanın günü 1 (Pazartesi) ile 7 (Pazar) arasında olmalı' using errcode = '22023';
    end if;
    perform private.check_day_hours(v_day.value);
  end loop;
  return new;
end
$$;
create trigger check_work_calendar before insert or update on public.work_calendars
  for each row execute function private.check_work_calendar();

create function private.check_calendar_exception()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.hours is not null then
    perform private.check_day_hours(new.hours);
  end if;
  return new;
end
$$;
create trigger check_calendar_exception before insert or update on public.calendar_exceptions
  for each row execute function private.check_calendar_exception();

-- The calendar that applies: the given one, else the firm's default; null means the built-in week.
create function private.resolve_calendar(p_tenant_id uuid, p_calendar_id uuid)
returns public.work_calendars
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from public.work_calendars c
  where c.tenant_id = p_tenant_id and (c.id = p_calendar_id or (p_calendar_id is null and c.is_default))
$$;

-- Working intervals of one local day: the calendar's exception, else the firm-wide exception, else a
-- public holiday (closed, or work until 13:00 on a half day), else the week.
create function private.calendar_day_hours(p_tenant_id uuid, p_calendar public.work_calendars, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ex public.calendar_exceptions;
  v_hol public.holidays;
  v_week jsonb := coalesce(p_calendar.week,
    '{"1": [["09:00", "18:00"]], "2": [["09:00", "18:00"]], "3": [["09:00", "18:00"]],
      "4": [["09:00", "18:00"]], "5": [["09:00", "18:00"]]}');
  v_hours jsonb := coalesce(v_week -> extract(isodow from p_day)::text, '[]');
begin
  select * into v_ex from public.calendar_exceptions e
  where e.tenant_id = p_tenant_id and e.day = p_day
    and (e.calendar_id = p_calendar.id or e.calendar_id is null)
  order by e.calendar_id is null
  limit 1;
  if v_ex.id is not null then
    return coalesce(v_ex.hours, '[]');
  end if;
  select * into v_hol from public.holidays where day = p_day;
  if v_hol.day is null then
    return v_hours;
  elsif not v_hol.half_day then
    return '[]';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_array(h ->> 0, least(h ->> 1, '13:00')))
    from jsonb_array_elements(v_hours) h where h ->> 0 < '13:00'), '[]');
end
$$;

-- p_from plus p_seconds of working time (SLA "iş saati", doc §8.2).
create function private.add_work_time(p_tenant_id uuid, p_calendar_id uuid, p_from timestamptz, p_seconds numeric)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.work_calendars := private.resolve_calendar(p_tenant_id, p_calendar_id);
  v_tz text := coalesce(v_cal.timezone, 'Europe/Istanbul');
  v_day date := (p_from at time zone v_tz)::date;
  v_left interval := make_interval(secs => greatest(p_seconds, 0));
  v_h jsonb;
  v_start timestamptz;
  v_end timestamptz;
begin
  if v_left = interval '0' then
    return p_from;
  end if;
  for i in 1..3660 loop
    for v_h in select value from jsonb_array_elements(private.calendar_day_hours(p_tenant_id, v_cal, v_day)) loop
      v_start := greatest(p_from, (v_day + (v_h ->> 0)::time) at time zone v_tz);
      v_end := case when v_h ->> 1 = '24:00' then (v_day + 1)::timestamp at time zone v_tz
        else (v_day + (v_h ->> 1)::time) at time zone v_tz end;
      if v_end > v_start then
        if v_end - v_start >= v_left then
          return v_start + v_left;
        end if;
        v_left := v_left - (v_end - v_start);
      end if;
    end loop;
    v_day := v_day + 1;
  end loop;
  raise exception 'Takvimde çalışma saati yok' using errcode = '22023';
end
$$;

-- The working day p_days working days after p_from (P-16 "5 iş günü"); 0 returns p_from.
create function private.add_work_days(p_tenant_id uuid, p_calendar_id uuid, p_from date, p_days int)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.work_calendars := private.resolve_calendar(p_tenant_id, p_calendar_id);
  v_day date := p_from;
  v_left int := greatest(p_days, 0);
begin
  for i in 1..3660 loop
    exit when v_left = 0;
    v_day := v_day + 1;
    if jsonb_array_length(private.calendar_day_hours(p_tenant_id, v_cal, v_day)) > 0 then
      v_left := v_left - 1;
    end if;
  end loop;
  if v_left > 0 then
    raise exception 'Takvimde çalışma günü yok' using errcode = '22023';
  end if;
  return v_day;
end
$$;

-- Public holidays of Türkiye (2429 sayılı Kanun). Arife days end work at 13:00. Dates of religious
-- holidays as announced by Diyanet. Later years are added by migration.
insert into public.holidays (day, name, half_day) values
  ('2026-01-01', 'Yılbaşı', false),
  ('2026-03-19', 'Ramazan Bayramı arifesi', true),
  ('2026-03-20', 'Ramazan Bayramı 1. gün', false),
  ('2026-03-21', 'Ramazan Bayramı 2. gün', false),
  ('2026-03-22', 'Ramazan Bayramı 3. gün', false),
  ('2026-04-23', 'Ulusal Egemenlik ve Çocuk Bayramı', false),
  ('2026-05-01', 'Emek ve Dayanışma Günü', false),
  ('2026-05-19', 'Atatürk''ü Anma, Gençlik ve Spor Bayramı', false),
  ('2026-05-26', 'Kurban Bayramı arifesi', true),
  ('2026-05-27', 'Kurban Bayramı 1. gün', false),
  ('2026-05-28', 'Kurban Bayramı 2. gün', false),
  ('2026-05-29', 'Kurban Bayramı 3. gün', false),
  ('2026-05-30', 'Kurban Bayramı 4. gün', false),
  ('2026-07-15', 'Demokrasi ve Millî Birlik Günü', false),
  ('2026-08-30', 'Zafer Bayramı', false),
  ('2026-10-28', 'Cumhuriyet Bayramı arifesi', true),
  ('2026-10-29', 'Cumhuriyet Bayramı', false),
  ('2027-01-01', 'Yılbaşı', false),
  ('2027-03-08', 'Ramazan Bayramı arifesi', true),
  ('2027-03-09', 'Ramazan Bayramı 1. gün', false),
  ('2027-03-10', 'Ramazan Bayramı 2. gün', false),
  ('2027-03-11', 'Ramazan Bayramı 3. gün', false),
  ('2027-04-23', 'Ulusal Egemenlik ve Çocuk Bayramı', false),
  ('2027-05-01', 'Emek ve Dayanışma Günü', false),
  ('2027-05-15', 'Kurban Bayramı arifesi', true),
  ('2027-05-16', 'Kurban Bayramı 1. gün', false),
  ('2027-05-17', 'Kurban Bayramı 2. gün', false),
  ('2027-05-18', 'Kurban Bayramı 3. gün', false),
  ('2027-05-19', 'Kurban Bayramı 4. gün; Atatürk''ü Anma, Gençlik ve Spor Bayramı', false),
  ('2027-07-15', 'Demokrasi ve Millî Birlik Günü', false),
  ('2027-08-30', 'Zafer Bayramı', false),
  ('2027-10-28', 'Cumhuriyet Bayramı arifesi', true),
  ('2027-10-29', 'Cumhuriyet Bayramı', false);
