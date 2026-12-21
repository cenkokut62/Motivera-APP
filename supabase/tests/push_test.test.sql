-- Push test tools. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000034a0', 'pn-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000034a1', 'pn-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000034a2', 'pn-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000034a3', 'pn-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000034b0', 'pn-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pn-test-a', '00000000-0000-4000-a000-0000000034a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pn-test-a' and u.email in ('pn-gm@example.invalid', 'pn-mgr@example.invalid', 'pn-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'pn-test-b', '00000000-0000-4000-a000-0000000034b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('pn-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('pn-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('pn-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000034a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('pn-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000034a2', (select id from public.departments where tenant_id = pg_temp.tid('pn-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000034a1'),
  ('50000000-0000-4000-a000-0000000034a3', (select id from public.departments where tenant_id = pg_temp.tid('pn-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000034a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000034a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000034a1'),
  ('50000000-0000-4000-a000-0000000034a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000034a2'),
  ('50000000-0000-4000-a000-0000000034a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000034a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a3');
select public.register_push_token('ExponentPushToken[abcdefghij123]', 'ios');
select is((select count(*)::int from public.my_push_devices()), 1, 'the person sees their device');
select is((select count(*)::int from public.my_push_devices() where platform = 'ios'), 1, 'with its platform');
select lives_ok($$select public.send_test_notification(pg_temp.tid('pn-test-a'))$$, 'a test notification is sent');
select throws_ok($$select public.send_test_notification(pg_temp.tid('pn-test-a'))$$, '53400', null, 'but not twice in a row');
select is((select status from public.my_last_push(pg_temp.tid('pn-test-a'))), 'pending', 'the push is queued');
select is((select kind from public.my_last_push(pg_temp.tid('pn-test-a'))), 'test', 'as a test');

-- a colleague sees none of it; an outsider cannot send
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a2');
select is((select count(*)::int from public.my_push_devices()), 0, 'a colleague has no devices of theirs');
select pg_temp.as_user('00000000-0000-4000-a000-0000000034b0');
select throws_ok($$select public.send_test_notification(pg_temp.tid('pn-test-a'))$$, '42501', null, 'another firm cannot send');
reset role;

select * from finish();
rollback;
