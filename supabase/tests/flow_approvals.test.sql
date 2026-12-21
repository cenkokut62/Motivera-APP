-- Approvals (F2.4a): approver selection, self-approval and leave replacement, quorum any/all,
-- scoped roles, inbox, isolation. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000018a0', 'ap-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000018a1', 'ap-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000018a2', 'ap-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000018a3', 'ap-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000018a4', 'ap-deputy@example.invalid'),
  ('00000000-0000-4000-a000-0000000018b0', 'ap-owner-b@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'ap-test-a', '00000000-0000-4000-a000-0000000018a0');
select create_tenant_with_owner('Batı Gıda', 'ap-test-b', '00000000-0000-4000-a000-0000000018b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ap-test-a' and u.email in ('ap-gm@example.invalid', 'ap-mgr@example.invalid',
  'ap-staff@example.invalid', 'ap-deputy@example.invalid');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ap-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

-- Structure: GM (top) > Müdür > Uzman, plus Yedek (deputy of the manager) under the GM.
insert into public.organizations (tenant_id, name) values (pg_temp.tid('ap-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ap-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000018a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ap-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000018a2', (select id from public.departments where tenant_id = pg_temp.tid('ap-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000018a1'),
  ('50000000-0000-4000-a000-0000000018a3', (select id from public.departments where tenant_id = pg_temp.tid('ap-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000018a2'),
  ('50000000-0000-4000-a000-0000000018a4', (select id from public.departments where tenant_id = pg_temp.tid('ap-test-a')), 'Yedek Uzman', '50000000-0000-4000-a000-0000000018a1');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000018a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000018a1'),
  ('50000000-0000-4000-a000-0000000018a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000018a2'),
  ('50000000-0000-4000-a000-0000000018a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000018a3'),
  ('50000000-0000-4000-a000-0000000018a4', 'DP', 'Pınar', 'Aydın', current_date, 'indefinite', '00000000-0000-4000-a000-0000000018a4');

-- Flows (as postgres): one manager (any), manager + GM (all), self-approval person, department head.
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a1', pg_temp.tid('ap-test-a'), 'Avans';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000018a1', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a1', $j${
    "start": "onay", "nodes": {
      "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
      "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$j$::jsonb);
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a2', pg_temp.tid('ap-test-a'), 'Çift onay';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000018a2', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a2',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval', 'quorum', 'all',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager'),
         jsonb_build_object('kind', 'person', 'id', pg_temp.emp('GM'))),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)));
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a3', pg_temp.tid('ap-test-a'), 'Kişi onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000018a3', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a3',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'person', 'id', pg_temp.emp('MD'))),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)));
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a4', pg_temp.tid('ap-test-a'), 'Müdür onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000018a4', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a4', $j${
    "start": "onay", "nodes": {
      "onay": {"type": "approval", "approvers": [{"kind": "department_head"}], "approved": "ok", "rejected": "ret"},
      "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$j$::jsonb);
-- Versions need publishing for flow_start.
update public.flow_versions set status = 'published', version = 1, published_at = now()
where id in ('40000000-0000-4000-a000-0000000018a1', '40000000-0000-4000-a000-0000000018a2',
  '40000000-0000-4000-a000-0000000018a3', '40000000-0000-4000-a000-0000000018a4');

-- 1-4: definition checks
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[],"approved":"a","rejected":"a"}}}')$$,
  '22023', null, 'an approval node needs approvers');
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[{"kind":"boss"}],"approved":"a","rejected":"a"}}}')$$,
  '22023', null, 'an unknown approver kind is refused');
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[{"kind":"role"}],"approved":"a","rejected":"a"}}}')$$,
  '22023', null, 'a role selector needs an id');
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[{"kind":"manager"}],"approved":"a","rejected":"zz"}}}')$$,
  '22023', null, 'the reject branch must exist');

-- 5-6: manager approval; the run waits for the manager only
select set_config('ap.run1', private.flow_start('30000000-0000-4000-a000-0000000018a1', pg_temp.emp('ST'), null, '{"amount": 5000}')::text, true);
select is((select status from public.flow_runs where id = current_setting('ap.run1')::uuid), 'waiting', 'the run waits for approval');
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run1')::uuid and a.status = 'pending'),
  pg_temp.emp('MD'), 'the manager is the approver');

select set_config('ap.appr1', (select a.id from public.flow_approvals a where a.run_id = current_setting('ap.run1')::uuid)::text, true);
set local role authenticated;
-- 7: the requester cannot approve
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a3');
select throws_ok(format($$select public.decide_approval(%L, true)$$, current_setting('ap.appr1')),
  '42501', 'forbidden', 'a non-approver cannot decide');
-- 8: the inbox shows the request to the manager only
select is((select count(*) from public.my_approvals(pg_temp.tid('ap-test-a'))), 0::bigint, 'the requester has no pending approvals');
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a2');
select is((select subject_name from public.my_approvals(pg_temp.tid('ap-test-a')) limit 1), 'Burak Yıldız', 'the manager sees the request');
-- 10: approval completes the run
select is(public.decide_approval(current_setting('ap.appr1')::uuid, true, 'Uygundur'),
  'approved', 'the manager approves');
reset role;
select is((select outcome from public.flow_runs where id = current_setting('ap.run1')::uuid), 'approved', 'the run ended approved');
select is((select output from public.flow_run_steps where run_id = current_setting('ap.run1')::uuid and node_type = 'approval_decision'),
  '{"decision": "approved"}'::jsonb, 'the history keeps the decision but not the comment');
-- 12: no second decision
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a2');
select throws_ok(format($$select public.decide_approval(%L, true)$$, current_setting('ap.appr1')),
  '22023', null, 'an approval is decided once');

-- 13-14: quorum all (manager + GM): one approval keeps it open, a rejection ends it
reset role;
select set_config('ap.run2', private.flow_start('30000000-0000-4000-a000-0000000018a2', pg_temp.emp('ST'), null, '{}')::text, true);
select is((select count(*) from public.flow_approvals where run_id = current_setting('ap.run2')::uuid and status = 'pending'), 2::bigint, 'both approvers are asked');
select set_config('ap.a2md', (select a.id from public.flow_approvals a where a.run_id = current_setting('ap.run2')::uuid and a.approver_employee_id = pg_temp.emp('MD'))::text, true);
select set_config('ap.a2gm', (select a.id from public.flow_approvals a where a.run_id = current_setting('ap.run2')::uuid and a.approver_employee_id = pg_temp.emp('GM'))::text, true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a2');
select is(public.decide_approval(current_setting('ap.a2md')::uuid, true),
  'pending', 'with quorum all one approval does not decide');
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a1');
select is(public.decide_approval(current_setting('ap.a2gm')::uuid, false),
  'rejected', 'one rejection rejects');
reset role;
select is((select outcome from public.flow_runs where id = current_setting('ap.run2')::uuid), 'rejected', 'the run ended rejected');

-- 16: self-approval goes to the deputy (the manager approves their own request)
update public.employees set deputy_employee_id = pg_temp.emp('DP') where id = pg_temp.emp('MD');
select set_config('ap.run3', private.flow_start('30000000-0000-4000-a000-0000000018a3', pg_temp.emp('MD'), null, '{}')::text, true);
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run3')::uuid), pg_temp.emp('DP'),
  'a requester never approves their own request: the deputy does');
-- 17: without a deputy the request goes up to the manager's manager
update public.employees set deputy_employee_id = null where id = pg_temp.emp('MD');
select set_config('ap.run4', private.flow_start('30000000-0000-4000-a000-0000000018a3', pg_temp.emp('MD'), null, '{}')::text, true);
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run4')::uuid), pg_temp.emp('GM'),
  'with no deputy it goes one level up');
-- 18: nobody left to approve fails the start
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a5', pg_temp.tid('ap-test-a'), 'GM onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition, status, version, published_at) values
  ('40000000-0000-4000-a000-0000000018a5', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a5',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'person', 'id', pg_temp.emp('GM'))),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
   'published', 1, now());
select throws_ok(format($$select private.flow_start('30000000-0000-4000-a000-0000000018a5', %L, null, '{}')$$, pg_temp.emp('GM')),
  '22023', null, 'with no one to approve the start is refused');

-- 19: a manager on leave is replaced by the deputy
update public.employees set deputy_employee_id = pg_temp.emp('DP'), status = 'on_leave' where id = pg_temp.emp('MD');
select set_config('ap.run5', private.flow_start('30000000-0000-4000-a000-0000000018a1', pg_temp.emp('ST'), null, '{}')::text, true);
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run5')::uuid), pg_temp.emp('DP'),
  'an approver on leave is replaced by the deputy');
-- 20: department head
update public.departments set manager_employee_id = pg_temp.emp('GM') where tenant_id = pg_temp.tid('ap-test-a');
select set_config('ap.run6', private.flow_start('30000000-0000-4000-a000-0000000018a4', pg_temp.emp('ST'), null, '{}')::text, true);
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run6')::uuid), pg_temp.emp('GM'),
  'the department head approves');
-- 21: a role selector
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000018a1', pg_temp.tid('ap-test-a'), 'Onaycı');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000018a1', '60000000-0000-4000-a000-0000000018a1');
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000018a6', pg_temp.tid('ap-test-a'), 'Rol onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition, status, version, published_at) values
  ('40000000-0000-4000-a000-0000000018a6', pg_temp.tid('ap-test-a'), '30000000-0000-4000-a000-0000000018a6',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'role', 'id', '60000000-0000-4000-a000-0000000018a1')),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
   'published', 1, now());
select set_config('ap.run7', private.flow_start('30000000-0000-4000-a000-0000000018a6', pg_temp.emp('ST'), null, '{}')::text, true);
select is((select a.approver_employee_id from public.flow_approvals a where a.run_id = current_setting('ap.run7')::uuid), pg_temp.emp('GM'),
  'holders of the role approve');
select set_config('ap.appr7', (select a.id from public.flow_approvals a where a.run_id = current_setting('ap.run7')::uuid)::text, true);

-- 22: the outbox got an approval message for the approver
select is((select count(*) from private.outbox where run_id = current_setting('ap.run7')::uuid and template = 'approval_requested'),
  1::bigint, 'the approver is notified through the outbox');

set local role authenticated;
-- 23: another firm cannot decide
select pg_temp.as_user('00000000-0000-4000-a000-0000000018b0');
select throws_ok(format($$select public.decide_approval(%L, true)$$, current_setting('ap.appr7')), '42501', 'forbidden',
  'another firm cannot decide');
-- 24: a long comment is refused
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a1');
select throws_ok(format($$select public.decide_approval(%L, true, %L)$$, current_setting('ap.appr7'), repeat('x', 501)),
  '22023', null, 'a comment is at most 500 characters');
-- 25-26: approvals are readable with flows.view only
select is((select count(*) from public.flow_approvals), 0::bigint, 'an approver without flows.view reads no approval rows');
select pg_temp.as_user('00000000-0000-4000-a000-0000000018a0');
select ok((select count(*) from public.flow_approvals) > 0, 'flows.view reads approvals');

select * from finish();
rollback;
