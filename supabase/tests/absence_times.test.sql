-- Hand-written absences: leave editors write, the person reads, nobody else.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'at-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a1', 'at-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a2', 'at-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a3', 'at-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'at-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'at-test-a', '00000000-0000-4000-a000-0000000048a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'at-test-a' and u.email in ('at-gm@example.invalid', 'at-mgr@example.invalid', 'at-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'at-test-b', '00000000-0000-4000-a000-0000000048b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('at-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('at-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('at-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000048a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('at-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000048a2', (select id from public.departments where tenant_id = pg_temp.tid('at-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a3', (select id from public.departments where tenant_id = pg_temp.tid('at-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000048a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000048a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a2'),
  ('50000000-0000-4000-a000-0000000048a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000048a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('at-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);


insert into public.work_calendars (tenant_id, name, is_default, week)
select pg_temp.tid('at-test-a'), 'Deneme takvimi', false, '{}'
where not exists (select 1 from public.work_calendars where tenant_id = pg_temp.tid('at-test-a') and is_default);
update public.work_calendars set week = '{"1": [["09:00","12:30"],["13:30","18:00"]], "2": [["09:00","12:30"],["13:30","18:00"]], "3": [["09:00","12:30"],["13:30","18:00"]], "4": [["09:00","12:30"],["13:30","18:00"]], "5": [["09:00","12:30"],["13:30","18:00"]]}',
  name = 'Deneme takvimi', is_default = true
where tenant_id = pg_temp.tid('at-test-a');

create function pg_temp.add(kind text, d date, e date, at time) returns text language sql as $$
  insert into public.absences (tenant_id, employee_id, kind, on_date, ends_on, at_time)
  values (current_setting('motivera.tenant')::uuid, current_setting('motivera.st')::uuid, kind, d, e, at)
  returning coalesce(minutes, days)::text
$$;
grant execute on function pg_temp.add(text, date, date, time) to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a0');
select is(pg_temp.add('late', date '2027-01-05', date '2027-01-05', '14:00'), '240', 'late counts shift time without the lunch break');
select is(pg_temp.add('left_early', date '2027-01-06', date '2027-01-06', '16:00'), '120', 'early leave counts to the end of the shift');
select throws_ok($$select pg_temp.add('late', date '2027-01-07', date '2027-01-07', '09:00')$$, '22023', null, 'nothing missed is refused');
select is(pg_temp.add('no_show', date '2027-01-08', date '2027-01-11', null), '2', 'absent days count working days only');
select throws_ok($$select pg_temp.add('no_show', date '2027-01-16', date '2027-01-17', null)$$, '22023', null, 'a weekend alone is refused');
select throws_ok($$insert into public.absences (tenant_id, employee_id, kind, on_date, ends_on, minutes)
  values (current_setting('motivera.tenant')::uuid, current_setting('motivera.st')::uuid, 'late', date '2027-01-12', date '2027-01-12', 1)$$,
  '42501', null, 'minutes cannot be written');
select is((select jsonb_array_length(hours) from public.employee_shift(current_setting('motivera.st')::uuid, date '2027-01-05')), 2, 'the editor reads the shift');
select is((select count(*)::int from public.firm_days_off(current_setting('motivera.tenant')::uuid, date '2027-01-04', date '2027-01-10')), 2, 'the weekend is off');
update public.tenants set leave_crowd_limit = 5 where id = current_setting('motivera.tenant')::uuid;
select is((select leave_crowd_limit::int from public.tenants where id = current_setting('motivera.tenant')::uuid), 5, 'the owner sets the limit');

select pg_temp.as_user('00000000-0000-4000-a000-0000000048a3');
update public.tenants set leave_crowd_limit = 9 where id = current_setting('motivera.tenant')::uuid;
select is((select leave_crowd_limit::int from public.tenants where id = current_setting('motivera.tenant')::uuid), 5, 'staff cannot');
select is((select count(*)::int from public.employee_shift(current_setting('motivera.st')::uuid, date '2027-01-05')), 0, 'nor read shifts');
select throws_ok($$select pg_temp.add('late', date '2027-01-13', date '2027-01-13', '10:00')$$, '42501', null, 'nor record');

select pg_temp.as_user('00000000-0000-4000-a000-0000000048b0');
select is((select count(*)::int from public.employee_shift(current_setting('motivera.st')::uuid, date '2027-01-05')), 0, 'another firm reads no shift');
select throws_ok($$select pg_temp.add('late', date '2027-01-05', date '2027-01-05', '09:00')$$, '42501', null, 'and gets no hint from a write');
select throws_ok($$select * from public.firm_days_off(current_setting('motivera.tenant')::uuid, date '2027-01-04', date '2027-01-10')$$, '42501', null, 'nor the days off');
select throws_ok($$select * from public.leave_calendar(current_setting('motivera.tenant')::uuid, date '2027-01-01', date '2027-01-31')$$, '42501', null, 'nor leave');

select * from finish();
rollback;
