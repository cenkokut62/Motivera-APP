-- Automatic celebrations: feed, push settings and the daily run. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000037a0', 'ce-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000037a1', 'ce-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000037a2', 'ce-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000037a3', 'ce-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000037a4', 'ce-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000037b0', 'ce-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ce-test-a', '00000000-0000-4000-a000-0000000037a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ce-test-a' and u.email in ('ce-gm@example.invalid', 'ce-mgr@example.invalid', 'ce-staff@example.invalid', 'ce-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ce-test-b', '00000000-0000-4000-a000-0000000037b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ce-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ce-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ce-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000037a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ce-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000037a2', (select id from public.departments where tenant_id = pg_temp.tid('ce-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000037a1'),
  ('50000000-0000-4000-a000-0000000037a3', (select id from public.departments where tenant_id = pg_temp.tid('ce-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000037a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('ce-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000037a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('ce-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000037a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000037a1'),
  ('50000000-0000-4000-a000-0000000037a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000037a2'),
  ('50000000-0000-4000-a000-0000000037a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000037a3'),
  ('50000000-0000-4000-a000-0000000037a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000037a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (n int);
grant all on ctx to public;
insert into ctx default values;

-- ST: birthday and 6-year anniversary on 2027-03-10; MD hired 2027-03-08; PR born on 29 Feb 2000
update public.employees set hire_date = date '2021-03-10' where id = pg_temp.emp('ST');
update public.employees set hire_date = date '2027-03-08' where id = pg_temp.emp('MD');
insert into public.employee_personal (employee_id, tenant_id, mobile_phone, birth_date) values
  (pg_temp.emp('ST'), pg_temp.tid('ce-test-a'), '+905550003700', date '1990-03-10'),
  (pg_temp.emp('PR'), pg_temp.tid('ce-test-a'), '+905550003701', date '2000-02-29');

select is((select count(*)::int from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2027-03-10') where kind = 'birthday' and first_name = 'Burak'), 1, 'a birthday is found');
select is((select years from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2027-03-10') where kind = 'anniversary'), 6, 'a work anniversary carries its years');
select is((select first_name from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2027-03-10') where kind = 'hire'), 'Selin', 'a new hire is shown for a week');
select is((select count(*)::int from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2027-03-20') where kind = 'hire'), 0, 'and not after it');
select is((select count(*)::int from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2027-02-28') where kind = 'birthday'), 1, '29 February is celebrated on 28 February in a common year');
select is((select count(*)::int from private.celebrations_for(pg_temp.tid('ce-test-a'), date '2028-02-28') where kind = 'birthday'), 0, 'but on the 29th in a leap year');

-- push settings
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000037a3');
select throws_ok($$select public.set_celebration_settings(pg_temp.tid('ce-test-a'), true, true, true)$$, '42501', null, 'staff cannot change the settings');
select lives_ok($$select * from public.celebrations(pg_temp.tid('ce-test-a'))$$, 'any person of the firm reads the day''s list');
select pg_temp.as_user('00000000-0000-4000-a000-0000000037b0');
select throws_ok($$select * from public.celebrations(pg_temp.tid('ce-test-a'))$$, '42501', null, 'another firm cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000037a0');
select public.set_celebration_settings(pg_temp.tid('ce-test-a'), true, false, false);
select throws_ok($$select public.save_announcement(pg_temp.tid('ce-test-a'), null, 'A', 'B', 'all', null, null, false, 'birthday')$$, '23514', null, 'birthday announcements cannot be written by hand');
reset role;

-- the daily run: not before 09:00, once per day, only the kinds the firm chose, never to the celebrated person
select is(private.run_celebrations(timestamptz '2027-03-10 08:30+03'), 0, 'nothing before nine');
update ctx set n = private.run_celebrations(timestamptz '2027-03-10 10:00+03');
select is((select count(*)::int from public.notifications where kind = 'celebration' and data ->> 'celebration' = 'birthday'), 3, 'the birthday goes to the three others, with the kind that chose it');
select is((select count(*)::int from public.notifications where kind = 'celebration' and data ->> 'celebration' <> 'birthday'), 0, 'hire and anniversary stay silent (not chosen)');
select is(private.run_celebrations(timestamptz '2027-03-10 15:00+03'), 0, 'a second run the same day sends nothing');

select * from finish();
rollback;
