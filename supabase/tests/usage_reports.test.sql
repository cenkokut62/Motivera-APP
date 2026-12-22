-- Leave usage and money request reports. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000053a0', 'ur-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000053a1', 'ur-hr@example.invalid'),
  ('00000000-0000-4000-a000-0000000053a2', 'ur-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000053b0', 'ur-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ur-test-a', '00000000-0000-4000-a000-0000000053a0');
select create_tenant_with_owner('Başka Firma', 'ur-test-b', '00000000-0000-4000-a000-0000000053b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
insert into public.tenant_members (tenant_id, user_id) values
  (pg_temp.tid('ur-test-a'), '00000000-0000-4000-a000-0000000053a1'),
  (pg_temp.tid('ur-test-a'), '00000000-0000-4000-a000-0000000053a2');
-- HR sees leave but not the requests.
insert into public.roles (tenant_id, name) values (pg_temp.tid('ur-test-a'), 'İzin sorumlusu');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, k from public.roles, unnest(array['employees.view', 'employees.leave.view']) k
  where tenant_id = pg_temp.tid('ur-test-a') and name = 'İzin sorumlusu';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000053a1', id from public.roles
  where tenant_id = pg_temp.tid('ur-test-a') and name = 'İzin sorumlusu';
-- The owner may have no position: the reports must still list the person.
insert into public.employees (id, tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type)
values ('40000000-0000-4000-a000-0000000053a1', pg_temp.tid('ur-test-a'), '00000000-0000-4000-a000-0000000053a0', 'UR1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite');

insert into public.flows (id, tenant_id, name) values
  ('60000000-0000-4000-a000-0000000053a1', pg_temp.tid('ur-test-a'), 'Ücretsiz izin'),
  ('60000000-0000-4000-a000-0000000053a2', pg_temp.tid('ur-test-a'), 'Masraf');
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select v.id, pg_temp.tid('ur-test-a'), v.flow, t.definition
from (values ('70000000-0000-4000-a000-0000000053a1'::uuid, '60000000-0000-4000-a000-0000000053a1'::uuid, 'unpaid_leave'),
  ('70000000-0000-4000-a000-0000000053a2', '60000000-0000-4000-a000-0000000053a2', 'expense')) v(id, flow, tpl)
join public.flow_templates t on t.key = v.tpl;
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, outcome, context, started_at, ended_at)
select pg_temp.tid('ur-test-a'), r.ver::uuid, '40000000-0000-4000-a000-0000000053a1', r.status, r.outcome, r.ctx::jsonb,
  r.started::timestamptz, r.ended::timestamptz
from (values
  ('70000000-0000-4000-a000-0000000053a1', 'completed', 'approved', '{"input": {"tarih": {"from": "2026-03-30", "to": "2026-04-03"}}, "params": {}, "vars": {"gun": 5, "cakisma": 0}}', '2026-03-20 09:00+03', '2026-03-21 09:00+03'),
  ('70000000-0000-4000-a000-0000000053a1', 'completed', 'rejected', '{"input": {"tarih": {"from": "2026-04-06", "to": "2026-04-07"}}, "params": {}, "vars": {"gun": 2, "cakisma": 0}}', '2026-03-20 09:00+03', '2026-03-21 09:00+03'),
  ('70000000-0000-4000-a000-0000000053a1', 'waiting', null, '{"input": {"tarih": {"from": "2026-04-08", "to": "2026-04-08"}}, "params": {}, "vars": {"gun": 1, "cakisma": 0}}', '2026-03-20 09:00+03', null),
  ('70000000-0000-4000-a000-0000000053a2', 'completed', 'approved', '{"input": {"masraflar": {"items": [{"category": "Yemek", "currency": "TRY", "amount": 450.5, "total": 450.5}]}}, "params": {}, "vars": {}}', '2026-04-01 00:30+03', '2026-04-02 09:00+03'),
  ('70000000-0000-4000-a000-0000000053a2', 'waiting', null, '{"input": {"masraflar": {"items": [{"category": "Ulaşım", "currency": "TRY", "amount": 90, "total": 90}]}}, "params": {}, "vars": {}}', '2026-04-30 23:30+03', null)
) r(ver, status, outcome, ctx, started, ended);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000053a1');
select results_eq($$select full_name, flow_name, from_date, to_date, days from public.leave_usage_report(pg_temp.tid('ur-test-a'), '2026-04-01', '2026-04-30')$$,
  $$values ('Burak Yıldız', 'Ücretsiz izin', date '2026-03-30', date '2026-04-03', 5::numeric)$$,
  'only approved leave that touches the range, with its working days');
select is_empty($$select 1 from public.leave_usage_report(pg_temp.tid('ur-test-a'), '2026-04-04', '2026-04-30')$$, 'nothing after it ends');
select throws_ok($$select * from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-04-01', '2026-04-30')$$, '42501', null,
  'money requests need flows.view');
select is((select count(*)::int from public.employee_report(pg_temp.tid('ur-test-a')) where employee_no = 'UR1'), 1, 'a person without a position is in the staff list');
select is((select count(*)::int from public.leave_report(pg_temp.tid('ur-test-a')) where employee_no = 'UR1'), 1, 'and in the leave balances');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a2');
select is_empty($$select 1 from public.leave_usage_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, 'a member without the permission reads no leave');
select throws_ok($$select * from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, '42501', null, 'and no money requests');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a0');
select results_eq($$select detail, field_label, amount, state from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-04-01', '2026-04-30')$$,
  $$values ('Ulaşım', 'Masraflar', 90::numeric, 'waiting'), ('Yemek', 'Masraflar', 450.5, 'approved')$$,
  'money requests with type, amount and state; both ends of the range in Istanbul time');
select is_empty($$select 1 from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-05-01', '2026-05-31')$$, 'none in another month');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053b0');
select is_empty($$select 1 from public.leave_usage_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, 'another firm reads no leave');
select throws_ok($$select * from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, '42501', null, 'nor money requests');
set local role anon;
select throws_ok($$select * from public.leave_usage_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, '42501', null, 'not without a session');
select throws_ok($$select * from public.money_request_report(pg_temp.tid('ur-test-a'), '2026-01-01', '2026-12-31')$$, '42501', null, 'neither report');
reset role;

select * from finish();
rollback;
