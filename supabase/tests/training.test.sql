-- Trainings: editors write, the person reads, another firm sees nothing; expiry is computed and reminded once.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000049a0', 'tr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a1', 'tr-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a2', 'tr-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a3', 'tr-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000049b0', 'tr-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'tr-test-a', '00000000-0000-4000-a000-0000000049a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'tr-test-a' and u.email in ('tr-gm@example.invalid', 'tr-mgr@example.invalid', 'tr-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'tr-test-b', '00000000-0000-4000-a000-0000000049b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('tr-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('tr-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('tr-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000049a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('tr-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000049a2', (select id from public.departments where tenant_id = pg_temp.tid('tr-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000049a1'),
  ('50000000-0000-4000-a000-0000000049a3', (select id from public.departments where tenant_id = pg_temp.tid('tr-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000049a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000049a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000049a1'),
  ('50000000-0000-4000-a000-0000000049a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000049a2'),
  ('50000000-0000-4000-a000-0000000049a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000049a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('tr-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);


set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000049a0');
insert into public.trainings (tenant_id, name, valid_months)
values (current_setting('motivera.tenant')::uuid, 'Yüksekte çalışma', 12);
select lives_ok($$insert into public.training_records (tenant_id, training_id, employee_id, completed_on) values
  (current_setting('motivera.tenant')::uuid, (select id from public.trainings), current_setting('motivera.st')::uuid, current_date - 360)$$, 'the owner records');
select is((select expires_on from public.training_records), (current_date - 360 + interval '12 months')::date, 'expiry from the validity');
select pg_temp.as_user('00000000-0000-4000-a000-0000000049a3');
select is((select count(*)::int from public.training_records), 1, 'the person sees their own');
select is((select count(*)::int from public.trainings), 1, 'and the training name');
select throws_ok($$insert into public.trainings (tenant_id, name) values (current_setting('motivera.tenant')::uuid, 'X')$$, '42501', null, 'but cannot write');
select pg_temp.as_user('00000000-0000-4000-a000-0000000049b0');
select is((select count(*)::int from public.training_records), 0, 'another firm sees nothing');
select is((select count(*)::int from public.trainings), 0, 'no catalogue either');
reset role;
select ok(private.run_training_reminders() >= 1, 'an expiring certificate is reminded');
select is((select reminded_stage from public.training_records where tenant_id = current_setting('motivera.tenant')::uuid), 1::smallint, 'once per stage');

select * from finish();
rollback;
