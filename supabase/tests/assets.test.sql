-- Assets / zimmet: items, assignment, digital receipt, return. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000041a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000041b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'as-test-a', '00000000-0000-4000-a000-0000000041a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'as-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'as-test-b', '00000000-0000-4000-a000-0000000041b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('as-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('as-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('as-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000041a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('as-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000041a2', (select id from public.departments where tenant_id = pg_temp.tid('as-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000041a1'),
  ('50000000-0000-4000-a000-0000000041a3', (select id from public.departments where tenant_id = pg_temp.tid('as-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000041a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('as-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000041a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('as-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000041a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000041a1'),
  ('50000000-0000-4000-a000-0000000041a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000041a2'),
  ('50000000-0000-4000-a000-0000000041a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000041a3'),
  ('50000000-0000-4000-a000-0000000041a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000041a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (a1 uuid, s1 uuid, n int);
grant all on ctx to public;
insert into ctx default values;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a3');
select throws_ok($$select public.save_asset(pg_temp.tid('as-test-a'), null, 'Z-1', 'Dizüstü', null, null, null)$$, '42501', null, 'staff cannot add items');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a0');
update ctx set a1 = public.save_asset(pg_temp.tid('as-test-a'), null, 'Z-0001', 'Dizüstü bilgisayar', 'Bilgisayar', 'SN123', null);
select ok((select a1 from ctx) is not null, 'a manager adds an item');
select throws_ok($$select public.save_asset(pg_temp.tid('as-test-a'), null, ' z-0001 ', 'Başka', null, null, null)$$, '23505', null, 'a tag is unique per firm, whatever its case');
update ctx set s1 = public.assign_asset((select a1 from ctx), pg_temp.emp('ST'), 'Teslim edildi');
select is((select status from public.list_assets(pg_temp.tid('as-test-a')) where id = (select a1 from ctx)), 'assigned', 'assigning marks it assigned');
select throws_ok($$select public.assign_asset((select a1 from ctx), pg_temp.emp('MD'), null)$$, '22023', null, 'an item that is out cannot be assigned again');
select throws_ok($$select public.retire_asset((select a1 from ctx))$$, '22023', null, 'an item that is out cannot be retired');
reset role;
select is((select count(*)::int from public.notifications where kind = 'asset_assigned' and read_at is null and data ->> 'title' = 'Dizüstü bilgisayar'), 1, 'the person gets a notification');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a3');
select is((select count(*)::int from public.my_assets(pg_temp.tid('as-test-a')) where confirmed_at is null), 1, 'the person sees it, not yet confirmed');
select throws_ok($$select * from public.employee_assets(pg_temp.emp('MD'))$$, '42501', null, 'but not another person''s items');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a2');
select throws_ok($$select public.confirm_asset((select s1 from ctx))$$, '42501', null, 'nobody else can confirm the receipt');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a3');
select public.confirm_asset((select s1 from ctx));
select is((select count(*)::int from public.my_assets(pg_temp.tid('as-test-a')) where confirmed_at is not null), 1, 'the receipt is confirmed');

select pg_temp.as_user('00000000-0000-4000-a000-0000000041b0');
select throws_ok($$select * from public.list_assets(pg_temp.tid('as-test-a'))$$, '42501', null, 'another firm sees nothing');

select pg_temp.as_user('00000000-0000-4000-a000-0000000041a0');
select public.return_asset((select s1 from ctx), 'Çizik var');
select is((select status from public.list_assets(pg_temp.tid('as-test-a')) where id = (select a1 from ctx)), 'in_stock', 'a return puts it back in stock');
select is((select return_note from public.employee_assets(pg_temp.emp('ST'))), 'Çizik var', 'and the history keeps the note');
select public.retire_asset((select a1 from ctx));
select is((select status from public.list_assets(pg_temp.tid('as-test-a')) where id = (select a1 from ctx)), 'retired', 'an item in stock can be retired');
reset role;

select * from finish();
rollback;
