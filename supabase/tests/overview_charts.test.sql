-- Start page charts: each part only with its permission, and never another firm's numbers. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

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

-- A second department, somebody who has left, and a manager whose role covers only Satış.
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000062a1', 'oc-mgr@example.invalid');
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid('oc-test-a'), '00000000-0000-4000-a000-0000000062a1');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('oc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000062a4', d.id, 'Operatör'
from public.departments d where d.tenant_id = pg_temp.tid('oc-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('50000000-0000-4000-a000-0000000062a4', 'PR', 'Ayşe', 'Kaya', date '2025-01-01', 'indefinite'),
  ('50000000-0000-4000-a000-0000000062a3', 'LV', 'Selin', 'Koç', date '2025-01-01', 'indefinite');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_reason = '03', leave_date = (date_trunc('month', current_date) - interval '40 days')::date
where employee_no = 'LV' and tenant_id = pg_temp.tid('oc-test-a');
insert into public.roles (tenant_id, name) values (pg_temp.tid('oc-test-a'), 'Satış sorumlusu');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, k from public.roles, unnest(array['employees.view', 'employees.leave.view']) k
  where tenant_id = pg_temp.tid('oc-test-a') and name = 'Satış sorumlusu';
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
  select r.tenant_id, '00000000-0000-4000-a000-0000000062a1', r.id, 'department', d.id
  from public.roles r, public.departments d
  where r.tenant_id = pg_temp.tid('oc-test-a') and r.name = 'Satış sorumlusu'
    and d.tenant_id = r.tenant_id and d.name = 'Satış';

-- Last month: 3 approved days in Satış and 7 in Üretim. Also one waiting and one rejected request.
insert into public.flows (id, tenant_id, name) values
  ('60000000-0000-4000-a000-0000000062a1', pg_temp.tid('oc-test-a'), 'Ücretsiz izin');
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select '70000000-0000-4000-a000-0000000062a1', pg_temp.tid('oc-test-a'), '60000000-0000-4000-a000-0000000062a1', t.definition
from public.flow_templates t where t.key = 'unpaid_leave';
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, outcome, context)
select e.tenant_id, '70000000-0000-4000-a000-0000000062a1', e.id, r.status, r.outcome,
  jsonb_build_object('input', jsonb_build_object('tarih', jsonb_build_object('from', d.day, 'to', d.day)),
    'params', '{}'::jsonb, 'vars', jsonb_build_object('gun', r.gun, 'cakisma', 0))
from (values ('ST', 'completed', 'approved', 3), ('PR', 'completed', 'approved', 7),
  ('ST', 'waiting', null, 1), ('ST', 'completed', 'rejected', 1)) r (no, status, outcome, gun)
join public.employees e on e.employee_no = r.no and e.tenant_id = pg_temp.tid('oc-test-a')
cross join (select (date_trunc('month', current_date) - interval '20 days')::date as day) d;

set local role authenticated;
select pg_temp.as_user('a0');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{headcount,11,total}')::int, 2,
  'the owner sees this month''s headcount, without the person who left');
select is(public.overview_charts(pg_temp.tid('oc-test-a')) -> 'departments', '[{"name": "Satış", "count": 1}, {"name": "Üretim", "count": 1}]'::jsonb,
  'and the departments');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{headcount,0,total}')::int, 3,
  'who left is still counted in earlier months');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{leave,10,days}')::numeric, 10::numeric,
  'approved leave days land in the month the leave starts');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) -> 'requests' -> 7) - 'week',
  '{"approved": 2, "waiting": 1, "rejected": 1}'::jsonb, 'this week''s requests by outcome');
select pg_temp.as_user('a1');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{headcount,11,total}')::int, 1,
  'a scoped manager counts only their own department');
select is((public.overview_charts(pg_temp.tid('oc-test-a')) #>> '{leave,10,days}')::numeric, 3::numeric,
  'and only its leave');
select is(public.overview_charts(pg_temp.tid('oc-test-a')) ? 'requests', false, 'without flows.view no requests');
select pg_temp.as_user('a0');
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
