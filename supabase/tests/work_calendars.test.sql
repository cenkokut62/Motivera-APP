-- Working calendars and public holidays (F2.3): tenant isolation, checks, day hours, working time and
-- working days. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000014a0', 'wc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000014a1', 'wc-member-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000014b0', 'wc-owner-b@example.invalid');
select create_tenant_with_owner('Marmara Gıda', 'wc-test-a', '00000000-0000-4000-a000-0000000014a0');
select create_tenant_with_owner('Toros Kimya', 'wc-test-b', '00000000-0000-4000-a000-0000000014b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000014a1' from public.tenants where slug = 'wc-test-a';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;

-- 1-6: the owner writes calendars and exceptions; the database checks them
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000014a0');
insert into public.work_calendars (id, tenant_id, name, is_default, week) values
  ('60000000-0000-4000-a000-0000000014a1', pg_temp.tid('wc-test-a'), 'Merkez Ofis', true,
    '{"1": [["09:00", "12:30"], ["13:30", "18:00"]], "2": [["09:00", "12:30"], ["13:30", "18:00"]],
      "3": [["09:00", "12:30"], ["13:30", "18:00"]], "4": [["09:00", "12:30"], ["13:30", "18:00"]],
      "5": [["09:00", "12:30"], ["13:30", "18:00"]]}'),
  ('60000000-0000-4000-a000-0000000014a2', pg_temp.tid('wc-test-a'), 'Fabrika', false,
    '{"1": [["08:00", "17:00"]], "2": [["08:00", "17:00"]], "3": [["08:00", "17:00"]], "4": [["08:00", "17:00"]],
      "5": [["08:00", "17:00"]], "6": [["08:00", "13:00"]]}');
select is((select count(*) from public.work_calendars), 2::bigint, 'the owner writes the firm''s calendars');
select throws_ok($$insert into public.work_calendars (tenant_id, name, is_default)
  values (pg_temp.tid('wc-test-a'), 'İkinci varsayılan', true)$$, '23505', null, 'a firm has one default calendar');
select throws_ok($$update public.work_calendars set week = '{"1": [["13:00", "12:00"]]}'
  where id = '60000000-0000-4000-a000-0000000014a2'$$, '22023', null, 'an interval must end after it starts');
select throws_ok($$update public.work_calendars set week = '{"8": [["09:00", "12:00"]]}'
  where id = '60000000-0000-4000-a000-0000000014a2'$$, '22023', null, 'weekdays run 1 to 7');
select throws_ok($$update public.work_calendars set timezone = 'Mars/Olympus'
  where id = '60000000-0000-4000-a000-0000000014a2'$$, '22023', null, 'the time zone must exist');
insert into public.calendar_exceptions (tenant_id, calendar_id, day, name, hours) values
  (pg_temp.tid('wc-test-a'), null, '2026-12-31', 'Yılsonu', '[["09:00", "12:00"]]'),
  (pg_temp.tid('wc-test-a'), '60000000-0000-4000-a000-0000000014a2', '2026-12-31', 'Sayım günü', '[["08:00", "17:00"]]'),
  (pg_temp.tid('wc-test-a'), null, '2026-12-30', 'Envanter sayımı', null),
  (pg_temp.tid('wc-test-a'), '60000000-0000-4000-a000-0000000014a2', '2026-05-27', 'Bayramda nöbet', '[["08:00", "12:00"]]');
select is((select count(*) from public.calendar_exceptions), 4::bigint, 'the owner writes exceptions');

-- 7-11: isolation and permissions
select pg_temp.as_user('00000000-0000-4000-a000-0000000014b0');
select is((select count(*) from public.work_calendars), 0::bigint, 'another firm reads no calendar');
select is((select count(*) from public.calendar_exceptions), 0::bigint, 'another firm reads no exception');
select throws_ok($$insert into public.work_calendars (tenant_id, name)
  values (pg_temp.tid('wc-test-a'), 'Sızma')$$, '42501', null, 'another firm cannot add a calendar');
select pg_temp.as_user('00000000-0000-4000-a000-0000000014a1');
select is((select count(*) from public.work_calendars), 2::bigint, 'a member reads the firm''s calendars');
select throws_ok($$insert into public.calendar_exceptions (tenant_id, day, name)
  values (pg_temp.tid('wc-test-a'), '2026-12-29', 'İzinsiz')$$, '42501', null,
  'a member without calendars.manage cannot add an exception');
select ok((select count(*) > 30 from public.holidays), 'members read public holidays');
select throws_ok($$insert into public.holidays (day, name) values ('2026-12-30', 'Uydurma')$$, '42501', null,
  'only Motivera writes public holidays');
reset role;

-- 14-18: day hours
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), null), '2026-12-14'),
  '[["09:00", "12:30"], ["13:30", "18:00"]]'::jsonb, 'no calendar given: the default''s week');
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), null), '2026-05-27'), '[]'::jsonb, 'a public holiday is closed');
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), null), '2026-05-26'),
  '[["09:00", "12:30"]]'::jsonb, 'an arife ends work at 13:00');
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), '60000000-0000-4000-a000-0000000014a2'), '2026-12-31'),
  '[["08:00", "17:00"]]'::jsonb, 'a calendar''s own exception wins over the firm-wide one');
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), null), '2026-12-30'),
  '[]'::jsonb, 'a firm exception with no hours closes the day');
select is(private.calendar_day_hours(pg_temp.tid('wc-test-a'),
  private.resolve_calendar(pg_temp.tid('wc-test-a'), '60000000-0000-4000-a000-0000000014a2'), '2026-05-27'),
  '[["08:00", "12:00"]]'::jsonb, 'an exception turns a holiday into a working day');

-- 20-22: working time (Istanbul is UTC+3)
select is(private.add_work_time(pg_temp.tid('wc-test-a'), null, '2026-12-14 17:00+03', 7200),
  '2026-12-15 10:00+03'::timestamptz, '2 working hours from Monday 17:00 end Tuesday 10:00');
select is(private.add_work_time(pg_temp.tid('wc-test-a'), null, '2026-12-18 12:00+03', 172800),
  '2026-12-28 12:00+03'::timestamptz, '48 working hours skip the lunch breaks and weekends');
select is(private.add_work_time(pg_temp.tid('wc-test-b'), null, '2026-05-25 17:00+03', 21600),
  '2026-06-01 10:00+03'::timestamptz, 'a firm with no calendar uses 09–18 and skips the bayram');

-- 23-24: working days (P-16 "5 iş günü")
select is(private.add_work_days(pg_temp.tid('wc-test-a'), null, '2026-05-22', 5), '2026-06-03'::date,
  '5 working days after Friday 22 May skip the Kurban Bayramı (the arife counts)');
select is(private.add_work_days(pg_temp.tid('wc-test-a'), '60000000-0000-4000-a000-0000000014a2', '2026-12-18', 1),
  '2026-12-19'::date, 'Saturday is a working day in the factory calendar');

select * from finish();
rollback;
