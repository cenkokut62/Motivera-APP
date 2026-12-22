-- Announcements: scheduled publishing and reminders. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000038a0', 'sc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000038a1', 'sc-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000038a2', 'sc-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000038a3', 'sc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000038a4', 'sc-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000038b0', 'sc-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'sc-test-a', '00000000-0000-4000-a000-0000000038a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'sc-test-a' and u.email in ('sc-gm@example.invalid', 'sc-mgr@example.invalid', 'sc-staff@example.invalid', 'sc-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'sc-test-b', '00000000-0000-4000-a000-0000000038b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('sc-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('sc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('sc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000038a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('sc-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000038a2', (select id from public.departments where tenant_id = pg_temp.tid('sc-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000038a1'),
  ('50000000-0000-4000-a000-0000000038a3', (select id from public.departments where tenant_id = pg_temp.tid('sc-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000038a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('sc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000038a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('sc-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000038a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000038a1'),
  ('50000000-0000-4000-a000-0000000038a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000038a2'),
  ('50000000-0000-4000-a000-0000000038a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000038a3'),
  ('50000000-0000-4000-a000-0000000038a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000038a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (a1 uuid, a2 uuid, a3 uuid, n int);
grant all on ctx to public;
insert into ctx default values;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
update ctx set a1 = public.save_announcement(pg_temp.tid('sc-test-a'), null, 'Yeni vardiya', 'Pazartesi başlıyor.', 'all', null, null, true, 'operations');
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a3');
select throws_ok($$select public.schedule_announcement((select a1 from ctx), now() + interval '10 minutes')$$, '42501', null, 'staff cannot schedule');
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
select throws_ok($$select public.schedule_announcement((select a1 from ctx), now() - interval '1 minute')$$, '22023', null, 'a past time is refused');
select public.schedule_announcement((select a1 from ctx), now() + interval '10 minutes');
select is((select status from public.list_announcements(pg_temp.tid('sc-test-a')) where id = (select a1 from ctx)), 'scheduled', 'it is scheduled');
select throws_ok($$select public.save_announcement(pg_temp.tid('sc-test-a'), (select a1 from ctx), 'X', 'Y', 'all', null, null, false, 'general')$$, '22023', null, 'a scheduled announcement is frozen');
reset role;
select is(private.run_scheduled_announcements(), 0, 'nothing runs before the time');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
select public.unschedule_announcement((select a1 from ctx));
select is((select status from public.list_announcements(pg_temp.tid('sc-test-a')) where id = (select a1 from ctx)), 'draft', 'unscheduling gives the draft back');
select public.schedule_announcement((select a1 from ctx), now() + interval '10 minutes');
reset role;
update public.announcements set publish_at = now() - interval '1 minute' where id = (select a1 from ctx);
select is(private.run_scheduled_announcements(), 1, 'a due announcement is published');
select is((select count(*)::int from public.announcement_recipients where announcement_id = (select a1 from ctx)), 4, 'to everyone');

-- the audience is gone by the time: back to a draft, no loop
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
update ctx set a2 = public.save_announcement(pg_temp.tid('sc-test-a'), null, 'Tek kişi', 'Merhaba', 'employees', null, array[pg_temp.emp('MD')], false, 'general');
select public.schedule_announcement((select a2 from ctx), now() + interval '10 minutes');
reset role;
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('MD');
update public.announcements set publish_at = now() - interval '1 minute' where id = (select a2 from ctx);
select is(private.run_scheduled_announcements(), 0, 'an announcement without recipients is not published');
select is((select status from public.announcements where id = (select a2 from ctx)), 'draft', 'and returns to a draft');

-- reminders
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a3');
select throws_ok($$select public.remind_announcement((select a1 from ctx))$$, '42501', null, 'staff cannot remind');
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
select is(public.remind_announcement((select a1 from ctx)), 3, 'everyone still there who has not read is reminded');
select throws_ok($$select public.remind_announcement((select a1 from ctx))$$, '22023', null, 'but only once a day');
reset role;
select is((select count(*)::int from public.notifications where kind = 'announcement_reminder' and (data ->> 'announcement_id')::uuid = (select a1 from ctx)), 3, 'each with an in-app notification');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000038b0');
select throws_ok($$select public.remind_announcement((select a1 from ctx))$$, '42501', null, 'another firm cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000038a0');
update ctx set a3 = public.save_announcement(pg_temp.tid('sc-test-a'), null, 'Taslak', 'Metin', 'all', null, null, false, 'general');
select public.schedule_announcement((select a3 from ctx), now() + interval '1 day');
select public.archive_announcement((select a3 from ctx));
select is((select count(*)::int from public.announcements where id = (select a3 from ctx)), 0, 'archiving a scheduled one deletes it like a draft');
reset role;

select * from finish();
rollback;
