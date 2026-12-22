-- Assets bulk import. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000042a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000042b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'as2-test-a', '00000000-0000-4000-a000-0000000042a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'as2-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'as2-test-b', '00000000-0000-4000-a000-0000000042b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('as2-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('as2-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('as2-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000042a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('as2-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000042a2', (select id from public.departments where tenant_id = pg_temp.tid('as2-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a3', (select id from public.departments where tenant_id = pg_temp.tid('as2-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000042a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('as2-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000042a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('as2-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000042a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a2'),
  ('50000000-0000-4000-a000-0000000042a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000042a3'),
  ('50000000-0000-4000-a000-0000000042a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (n int);
grant all on ctx to public;
insert into ctx default values;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a3');
select throws_ok($$select public.import_assets(pg_temp.tid('as2-test-a'), '[{"tag":"I-1","name":"X"}]')$$, '42501', null, 'staff cannot import');
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a0');
select is(public.import_assets(pg_temp.tid('as2-test-a'), '[{"tag":"I-1","name":"Dizüstü","category":"Bilgisayar"},{"tag":"I-2","name":"Telefon","serial_no":"S9"}]'), 2, 'two rows added');
select throws_ok($$select public.import_assets(pg_temp.tid('as2-test-a'), '[{"tag":"I-3","name":"Yeni"},{"tag":" i-1 ","name":"Çift"}]')$$, '22023', 'Satır 2: Bu zimmet numarası zaten kullanılıyor', 'a duplicate names its line');
select is((select count(*)::int from public.list_assets(pg_temp.tid('as2-test-a')) where tag = 'I-3'), 0, 'and nothing of the batch is kept');
select throws_ok($$select public.import_assets(pg_temp.tid('as2-test-a'), '[]')$$, '22023', null, 'an empty list is refused');
reset role;

select * from finish();
rollback;
