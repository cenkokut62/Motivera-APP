-- New keys of the start page: ids and totals follow the same permissions as the numbers. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000071a0', 'db-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000071a1', 'db-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000071a3', 'db-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000071b0', 'db-owner-b@example.invalid');

select create_tenant_with_owner('Pano Gıda', 'db-test-a', '00000000-0000-4000-a000-0000000071a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'db-test-a' and u.email in ('db-mgr@example.invalid', 'db-staff@example.invalid');
select create_tenant_with_owner('Başka Firma', 'db-test-b', '00000000-0000-4000-a000-0000000071b0');

create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000071' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('db-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('db-test-a');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('db-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000071a3', d.id, 'Satış Uzmanı'
from public.departments d where d.tenant_id = pg_temp.tid('db-test-a') and d.name = 'Satış';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000071a4', d.id, 'Operatör'
from public.departments d where d.tenant_id = pg_temp.tid('db-test-a') and d.name = 'Üretim';
-- Both joined today, one in each department.
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000071a3', 'ST', 'Burak', 'Yıldız', (now() at time zone 'Europe/Istanbul')::date,
    'indefinite', '00000000-0000-4000-a000-0000000071a3'),
  ('50000000-0000-4000-a000-0000000071a4', 'PR', 'Ayşe', 'Kaya', (now() at time zone 'Europe/Istanbul')::date,
    'indefinite', null);
insert into public.roles (tenant_id, name) values (pg_temp.tid('db-test-a'), 'Satış sorumlusu');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'employees.view' from public.roles
  where tenant_id = pg_temp.tid('db-test-a') and name = 'Satış sorumlusu';
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
  select r.tenant_id, '00000000-0000-4000-a000-0000000071a1', r.id, 'department', d.id
  from public.roles r, public.departments d
  where r.tenant_id = pg_temp.tid('db-test-a') and r.name = 'Satış sorumlusu'
    and d.tenant_id = r.tenant_id and d.name = 'Satış';

set local role authenticated;
select pg_temp.as_user('a3');
select is(jsonb_array_length(public.overview(pg_temp.tid('db-test-a')) #> '{firm,people}'), 2,
  'any employee sees who joined this week');
select is((select bool_or((p ->> 'can_open')::boolean)
  from jsonb_array_elements(public.overview(pg_temp.tid('db-test-a')) #> '{firm,people}') p), false,
  'but may not open their cards without the permission');
select is(public.overview(pg_temp.tid('db-test-a')) #>> '{firm,away_total}', '0', 'nobody is away');
select is(public.overview(pg_temp.tid('db-test-a')) -> 'firm' ?| array['documents_required', 'checklist_tasks'], false,
  'no firm totals without a role');
select is(public.overview_charts(pg_temp.tid('db-test-a')) ?| array['moves', 'requests_monthly', 'departments_total'],
  false, 'and no firm charts');
select is(jsonb_array_length(public.overview_charts(pg_temp.tid('db-test-a')) -> 'away_days'), 14,
  'but the next fourteen days of the calendar');
select pg_temp.as_user('a0');
select is(public.overview(pg_temp.tid('db-test-a')) -> 'firm' ? 'people', false, 'an owner without a card gets no people');
select is((public.overview(pg_temp.tid('db-test-a')) #>> '{firm,documents_required}')::int, 0, 'but the totals');
select is((public.overview_charts(pg_temp.tid('db-test-a')) #>> '{moves,11,joined}')::int, 2, 'and this month''s joiners');
select is(jsonb_array_length(public.overview_charts(pg_temp.tid('db-test-a')) -> 'requests_monthly'), 12,
  'and twelve months of requests');
select pg_temp.as_user('a1');
select is((public.overview_charts(pg_temp.tid('db-test-a')) #>> '{moves,11,joined}')::int, 1,
  'a scoped manager counts only their own department');
select is((public.overview_charts(pg_temp.tid('db-test-a')) ->> 'departments_total')::int, 1, 'also in the total');
select pg_temp.as_user('b0');
select throws_ok($$select public.overview(pg_temp.tid('db-test-a'))$$, '42501', null, 'another firm sees nothing');
reset role;

insert into public.assets (id, tenant_id, tag, name, status)
  values ('60000000-0000-4000-a000-0000000071a1', pg_temp.tid('db-test-a'), 'PC-1', 'Dizüstü', 'assigned');
insert into public.asset_assignments (tenant_id, asset_id, employee_id)
  select pg_temp.tid('db-test-a'), '60000000-0000-4000-a000-0000000071a1', id from public.employees
  where tenant_id = pg_temp.tid('db-test-a') and employee_no = 'PR';
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_reason = '03', leave_date = hire_date
  where tenant_id = pg_temp.tid('db-test-a') and employee_no = 'PR';
set local role authenticated;
select pg_temp.as_user('a0');
select is((select count(*)::int from public.asset_leavers(pg_temp.tid('db-test-a'))), 1, 'the asset still with a leaver');
select pg_temp.as_user('a1');
select throws_ok($$select public.asset_leavers(pg_temp.tid('db-test-a'))$$, '42501', null, 'needs assets.manage');
select pg_temp.as_user('b0');
select throws_ok($$select public.asset_leavers(pg_temp.tid('db-test-a'))$$, '42501', null, 'not another firm''s');
select pg_temp.as_user('a0');
select is(public.overview_trends(pg_temp.tid('db-test-a')) #>> '{assets_out,11,count}', '1',
  'the last point of a trend is the number above it');
select is(public.overview_trends(pg_temp.tid('db-test-a')) #>> '{assets_out,10,count}', '0', 'and last month had none');
select pg_temp.as_user('a1');
select is(public.overview_trends(pg_temp.tid('db-test-a')), '{}'::jsonb, 'no trends without the permissions');
select pg_temp.as_user('b0');
select is(public.overview_trends(pg_temp.tid('db-test-a')), '{}'::jsonb, 'nor for another firm');
reset role;

select * from finish();
rollback;
