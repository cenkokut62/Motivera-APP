-- Start page charts: each part only with its permission, and never another firm's numbers. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000062a0', 'oc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000062a3', 'oc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000062b0', 'oc-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000062c0', 'oc-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000062c1', 'oc-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000062c2', 'oc-hq-support@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'oc-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000062c1', 'Grafik firma'), ('20000000-0000-4000-a000-0000000062c2', 'Grafik destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000062c1', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000062c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000062c1', '20000000-0000-4000-a000-0000000062c1'),
  ('00000000-0000-4000-a000-0000000062c2', '20000000-0000-4000-a000-0000000062c2');

select create_tenant_with_owner('Grafik Gıda', 'oc-test-a', '00000000-0000-4000-a000-0000000062a0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000062a3' from public.tenants where slug = 'oc-test-a';
select create_tenant_with_owner('Başka Firma', 'oc-test-b', '00000000-0000-4000-a000-0000000062b0');

create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000062' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
grant execute on function pg_temp.as_user(text, text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('oc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('oc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000062a3', d.id, 'Satış Uzmanı'
from public.departments d where d.tenant_id = pg_temp.tid('oc-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
values ('50000000-0000-4000-a000-0000000062a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite',
  '00000000-0000-4000-a000-0000000062a3');

set local role authenticated;
select pg_temp.as_user('a0');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{headcount,11,total}')::int, 1,
  'the owner sees this month''s headcount');
select is(public.overview_charts(pg_temp.tid('oc-test-a')) -> 'departments', '[{"name": "Satış", "count": 1}]'::jsonb,
  'and the departments');
select is(jsonb_array_length(public.overview_charts(pg_temp.tid('oc-test-a')) -> 'requests'), 8, 'eight weeks of requests');
select is(jsonb_array_length(public.overview_charts(pg_temp.tid('oc-test-a')) -> 'leave'), 12, 'twelve months of leave');
select pg_temp.as_user('a3');
select is(public.overview_charts(pg_temp.tid('oc-test-a')) ?| array['headcount', 'departments', 'requests', 'leave'],
  false, 'staff without a role get no firm numbers');
select is(public.overview_charts(pg_temp.tid('oc-test-a')) ?& array['upcoming', 'announcements'], true,
  'but their own leave and announcements');
select pg_temp.as_user('b0');
select throws_ok($$select public.overview_charts(pg_temp.tid('oc-test-a'))$$, '42501', null, 'another firm sees nothing');
select throws_ok('select public.hq_overview_charts()', '42501', null, 'a firm owner may not read the HQ charts');
select pg_temp.as_user('c1', 'aal1');
select throws_ok('select public.hq_overview_charts()', '42501', null, 'HQ without the second factor may not either');
select pg_temp.as_user('c0');
select is(public.hq_overview_charts(), '{}'::jsonb, 'HQ without a permission gets nothing');
select pg_temp.as_user('c2');
select is((select array_agg(k) from jsonb_object_keys(public.hq_overview_charts()) k), array['support'],
  'support staff get only support');
select pg_temp.as_user('c1');
select is((select array_agg(k order by k) from jsonb_object_keys(public.hq_overview_charts()) k),
  array['packages', 'signups'], 'firm staff get sign-ups and packages');
select cmp_ok((public.hq_overview_charts() #>> '{signups,11,count}')::int, '>=', 2, 'this month''s new firms are counted');
set local role anon;
select throws_ok($$select public.overview_charts(pg_temp.tid('oc-test-a'))$$, '42501', null,
  'signed-out visitors cannot ask');
reset role;

select * from finish();
rollback;
