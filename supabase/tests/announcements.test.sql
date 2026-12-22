-- Announcements: publish and read confirmation. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000036a0', 'an-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a1', 'an-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a2', 'an-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a3', 'an-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a4', 'an-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000036b0', 'an-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'an-test-a', '00000000-0000-4000-a000-0000000036a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'an-test-a' and u.email in ('an-gm@example.invalid', 'an-mgr@example.invalid', 'an-staff@example.invalid', 'an-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'an-test-b', '00000000-0000-4000-a000-0000000036b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('an-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('an-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('an-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000036a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('an-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000036a2', (select id from public.departments where tenant_id = pg_temp.tid('an-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000036a1'),
  ('50000000-0000-4000-a000-0000000036a3', (select id from public.departments where tenant_id = pg_temp.tid('an-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000036a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('an-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000036a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('an-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000036a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a1'),
  ('50000000-0000-4000-a000-0000000036a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a2'),
  ('50000000-0000-4000-a000-0000000036a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000036a3'),
  ('50000000-0000-4000-a000-0000000036a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;







create temp table ctx (a1 uuid, a2 uuid, dept uuid, n int);
grant all on ctx to public;
insert into ctx default values;
update ctx set dept = (select id from public.departments where tenant_id = pg_temp.tid('an-test-a') and name = 'Satış');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000036a3');
select throws_ok($$select public.save_announcement(pg_temp.tid('an-test-a'), null, 'Merhaba', 'Metin', 'all', null, null, false, 'general')$$, '42501', null, 'staff cannot write announcements');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a0');
update ctx set a1 = public.save_announcement(pg_temp.tid('an-test-a'), null, 'Satış toplantısı', 'Cuma 10:00, toplantı odası.', 'departments', array[(select dept from ctx)], null, false, 'event');
update ctx set n = public.publish_announcement((select a1 from ctx));
select is((select kind from public.list_announcements(pg_temp.tid('an-test-a')) where id = (select a1 from ctx)), 'event', 'the type is stored');
select is((select n from ctx), 3, 'a department announcement reaches that department only (3 of 4)');
select throws_ok($$select public.save_announcement(pg_temp.tid('an-test-a'), (select a1 from ctx), 'X', 'Y', 'all', null, null, false, 'general')$$, '22023', null, 'a published announcement is frozen');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a3');
select is((select count(*)::int from public.my_announcements(pg_temp.tid('an-test-a'))), 1, 'the recipient sees it');
select is((select count(*)::int from public.notifications where kind = 'announcement' and read_at is null and data ->> 'title' = 'Satış toplantısı'), 1, 'with an unread notification');
select is((select summary from public.my_announcements(pg_temp.tid('an-test-a'))), 'Cuma 10:00, toplantı odası.', 'the list carries a plain summary');
select is((select body || '/' || kind from public.open_announcement((select a1 from ctx))), 'Cuma 10:00, toplantı odası./event', 'opening gives the text and the type');
select is((select count(*)::int from public.notifications where kind = 'announcement' and read_at is null), 0, 'and reads the notification');
select throws_ok($$select public.ack_announcement((select a1 from ctx))$$, '42501', null, 'no confirmation where none is asked');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a4');
select throws_ok($$select * from public.open_announcement((select a1 from ctx))$$, '42501', null, 'outside the audience it cannot be opened');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a0');
update ctx set a2 = public.save_announcement(pg_temp.tid('an-test-a'), null, 'Yeni yönetmelik', 'Lütfen okuyun.', 'all', null, null, true, 'urgent');
select is(public.publish_announcement((select a2 from ctx)), 4, 'a whole-firm announcement reaches everyone');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a3');
select lives_ok($$select public.ack_announcement((select a2 from ctx))$$, 'a required confirmation is given');

select pg_temp.as_user('00000000-0000-4000-a000-0000000036a0');
select throws_ok($$select public.save_announcement(pg_temp.tid('an-test-a'), null, 'A', 'B', 'all', null, null, false, 'nope')$$, '23514', null, 'an unknown type is refused');
select is((select acked from public.list_announcements(pg_temp.tid('an-test-a')) where id = (select a2 from ctx)), 1, 'the report counts it');
select is((select count(*)::int from public.announcement_report((select a1 from ctx)) where read_at is not null), 1, 'who read the first one is listed');
select public.archive_announcement((select a1 from ctx));

select pg_temp.as_user('00000000-0000-4000-a000-0000000036b0');
select throws_ok($$select * from public.list_announcements(pg_temp.tid('an-test-a'))$$, '42501', null, 'another firm sees nothing');
reset role;

select * from finish();
rollback;
