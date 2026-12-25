-- Hand-written absences: leave editors write, the person reads, nobody else.
begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000047a0', 'ab-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a1', 'ab-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a2', 'ab-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a3', 'ab-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000047b0', 'ab-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'ab-test-a', '00000000-0000-4000-a000-0000000047a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ab-test-a' and u.email in ('ab-gm@example.invalid', 'ab-mgr@example.invalid', 'ab-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ab-test-b', '00000000-0000-4000-a000-0000000047b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ab-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ab-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ab-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ab-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000047a2', (select id from public.departments where tenant_id = pg_temp.tid('ab-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a3', (select id from public.departments where tenant_id = pg_temp.tid('ab-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000047a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000047a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a2'),
  ('50000000-0000-4000-a000-0000000047a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000047a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('ab-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a0');
select lives_ok($$insert into public.absences (tenant_id, employee_id, kind, on_date, ends_on) values
  (current_setting('motivera.tenant')::uuid, current_setting('motivera.st')::uuid, 'late', current_date, current_date)$$, 'the owner records');
select is((select count(*)::int from public.absence_report(current_setting('motivera.tenant')::uuid, current_date, current_date)), 1, 'and reports');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a3');
select is((select count(*)::int from public.absences), 1, 'the person sees their own');
select throws_ok($$insert into public.absences (tenant_id, employee_id, kind, on_date, ends_on) values
  (current_setting('motivera.tenant')::uuid, current_setting('motivera.st')::uuid, 'no_show', current_date, current_date)$$, '42501', null, 'but cannot write');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047b0');
select is((select count(*)::int from public.absences), 0, 'another firm sees nothing');
select is((select count(*)::int from public.absence_report(current_setting('motivera.tenant')::uuid, current_date, current_date)), 0, 'nor in the report');

select * from finish();
rollback;
