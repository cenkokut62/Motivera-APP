-- Budget report, shared saved reports, VAT, data copy.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000044a0', 'rg-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a1', 'rg-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a2', 'rg-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a3', 'rg-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000044b0', 'rg-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rg-test-a', '00000000-0000-4000-a000-0000000044a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rg-test-a' and u.email in ('rg-gm@example.invalid', 'rg-mgr@example.invalid', 'rg-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'rg-test-b', '00000000-0000-4000-a000-0000000044b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('rg-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('rg-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('rg-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000044a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('rg-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000044a2', (select id from public.departments where tenant_id = pg_temp.tid('rg-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000044a1'),
  ('50000000-0000-4000-a000-0000000044a3', (select id from public.departments where tenant_id = pg_temp.tid('rg-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000044a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000044a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000044a1'),
  ('50000000-0000-4000-a000-0000000044a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000044a2'),
  ('50000000-0000-4000-a000-0000000044a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000044a1', pg_temp.tid('rg-test-a'), 'Panel');
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid('rg-test-a'), '60000000-0000-4000-a000-0000000044a1', 'panel.access');
insert into public.role_assignments (tenant_id, user_id, role_id)
select pg_temp.tid('rg-test-a'), u.id, '60000000-0000-4000-a000-0000000044a1' from auth.users u
where u.email = 'rg-mgr@example.invalid';
insert into public.department_budgets (tenant_id, department_id, amount)
select d.tenant_id, d.id, 1000 from public.departments d where d.tenant_id = pg_temp.tid('rg-test-a') limit 1;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a0');
select is((select remaining from public.department_budget_report(pg_temp.tid('rg-test-a'), current_date, current_date) limit 1),
  1000::numeric, 'an untouched budget is all there');
insert into public.saved_reports (tenant_id, report, name, shared) values (pg_temp.tid('rg-test-a'), 'avans', 'Avanslar', true);
insert into public.saved_reports (tenant_id, report, name) values (pg_temp.tid('rg-test-a'), 'personel', 'Kendime');
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a2');
select is((select string_agg(name, ',') from public.saved_reports), 'Avanslar', 'a colleague sees only the shared one');
with d as (delete from public.saved_reports returning 1)
select is((select count(*)::int from d), 0, 'and cannot delete it');
select throws_ok($$select public.department_budget_report(pg_temp.tid('rg-test-a'), current_date, current_date)$$, '42501', null,
  'budgets need org.edit');
select pg_temp.as_user('00000000-0000-4000-a000-0000000044b0');
select is((select count(*)::int from public.saved_reports), 0, 'another firm sees none');
reset role;

select is((private.expense_lines(pg_temp.tid('rg-test-a'),
  '{"key":"m","type":"expense_lines","options":["Yemek"],"currencies":["TRY"],"receipt_required":false}',
  jsonb_build_array(jsonb_build_object('category', 'Yemek', 'date', current_date, 'amount', 120, 'currency', 'TRY', 'vat', 20)),
  '{}') #>> '{items,0,vat}'), '20', 'VAT is kept');
select throws_ok($$select private.expense_lines(pg_temp.tid('rg-test-a'),
  '{"key":"m","type":"expense_lines","options":["Yemek"],"currencies":["TRY"],"receipt_required":false}',
  jsonb_build_array(jsonb_build_object('category', 'Yemek', 'date', current_date, 'amount', 120, 'currency', 'TRY', 'vat', 120)),
  '{}')$$, '22023', null, 'VAT cannot reach the amount');
select ok(pg_get_functiondef('private.export_tenant_data(uuid, boolean)'::regprocedure) like '%department_budgets%announcement-files%',
  'the data copy carries budgets and announcement files');

select * from finish();
rollback;
