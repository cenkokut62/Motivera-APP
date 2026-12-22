-- Announcements: location audience and automatic reminders. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'at-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'at-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a2', 'at-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a3', 'at-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a4', 'at-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'at-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'at-test-a', '00000000-0000-4000-a000-0000000046a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'at-test-a' and u.email in ('at-gm@example.invalid', 'at-mgr@example.invalid', 'at-staff@example.invalid', 'at-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'at-test-b', '00000000-0000-4000-a000-0000000046b0');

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
select '50000000-0000-4000-a000-0000000046a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('at-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000046a2', (select id from public.departments where tenant_id = pg_temp.tid('at-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a3', (select id from public.departments where tenant_id = pg_temp.tid('at-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000046a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('at-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('at-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000046a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a2'),
  ('50000000-0000-4000-a000-0000000046a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000046a3'),
  ('50000000-0000-4000-a000-0000000046a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a4');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create temp table ctx (a1 uuid, a2 uuid, loc uuid, other uuid);
grant all on ctx to public;
insert into ctx default values;
insert into public.locations (organization_id, tenant_id, name)
select id, tenant_id, 'Bursa' from public.organizations where tenant_id = pg_temp.tid('at-test-a');
insert into public.organizations (tenant_id, name) values (pg_temp.tid('at-test-b'), 'B');
insert into public.locations (organization_id, tenant_id, name)
select id, tenant_id, 'Ankara' from public.organizations where tenant_id = pg_temp.tid('at-test-b');
update ctx set loc = (select id from public.locations where tenant_id = pg_temp.tid('at-test-a')),
  other = (select id from public.locations where tenant_id = pg_temp.tid('at-test-b'));
update public.employees set location_id = (select loc from ctx) where id in (pg_temp.emp('ST'), pg_temp.emp('PR'));
create function pg_temp.reminded() returns int language sql as $$
  select count(*)::int from public.notifications where kind = 'announcement_reminder' and data ->> 'announcement_id' = (select a1::text from ctx)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
select throws_ok($$select public.save_announcement(pg_temp.tid('at-test-a'), null, 'T', 'M', 'locations', null, null, true)$$, '22023', null, 'a location must be chosen');
select throws_ok($$select public.save_announcement(pg_temp.tid('at-test-a'), null, 'T', 'M', 'locations', null, null, true, 'general', array[(select other from ctx)])$$, '22023', null, 'a location of another firm is refused');
update ctx set a1 = public.save_announcement(pg_temp.tid('at-test-a'), null, 'Bursa servisi', 'Saat değişti.', 'locations', null, null, true, 'general', array[(select loc from ctx)], true);
select public.save_announcement(pg_temp.tid('at-test-a'), (select a1 from ctx), 'Bursa servisi', 'Saat değişti.', 'locations', null, null, true, 'general', array[(select loc from ctx)]);
select is((select audience || ' ' || auto_remind from public.list_announcements(pg_temp.tid('at-test-a')) where id = (select a1 from ctx)), 'locations true', 'an old panel tab keeps the reminder choice');
select is(public.publish_announcement((select a1 from ctx)), 2, 'only the people of the location receive it');
update ctx set a2 = public.save_announcement(pg_temp.tid('at-test-a'), null, 'Hatırlatmasız', 'Metin', 'all', null, null, false);
select is(public.publish_announcement((select a2 from ctx)), 4, 'the whole firm still works');
select throws_ok($$select private.run_announcement_reminders()$$, '42501', null, 'users cannot run the job');
reset role;
select private.run_announcement_reminders();
select is(pg_temp.reminded(), 0, 'no reminder in the first three days');
update public.announcements set published_at = now() - interval '4 days' where tenant_id = pg_temp.tid('at-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select public.open_announcement((select a1 from ctx));
reset role;
select private.run_announcement_reminders();
select is(pg_temp.reminded(), 2, 'after three days: who has not read, and who read without confirming');
select is((select count(*)::int from public.notifications where kind = 'announcement_reminder' and data ->> 'announcement_id' = (select a2::text from ctx)), 0, 'nothing when the choice is off');
select private.run_announcement_reminders();
select is(pg_temp.reminded(), 2, 'not again within a week');
set local role authenticated;
select public.ack_announcement((select a1 from ctx));
reset role;
update public.announcements set last_reminded_at = now() - interval '8 days' where id = (select a1 from ctx);
select private.run_announcement_reminders();
select is(pg_temp.reminded(), 3, 'who confirmed is left alone');
update public.announcements set last_reminded_at = now() - interval '8 days', reminder_count = 3 where id = (select a1 from ctx);
select private.run_announcement_reminders();
select is(pg_temp.reminded(), 3, 'at most three times');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
select is(public.remind_announcement((select a1 from ctx)), 1, 'the manual button still works');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046b0');
select is((select count(*)::int from public.announcement_targets), 0, 'another firm reads no targets');
reset role;

select * from finish();
rollback;
