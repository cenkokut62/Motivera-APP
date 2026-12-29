-- Inbox actions: conversation, reminder, delegation, rule check, drafts. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000029a0', 'rt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a1', 'rt-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a2', 'rt-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a3', 'rt-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a4', 'rt-deputy@example.invalid'),
  ('00000000-0000-4000-a000-0000000029b0', 'rt-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rt-test-a', '00000000-0000-4000-a000-0000000029a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rt-test-a' and u.email in ('rt-gm@example.invalid', 'rt-mgr@example.invalid', 'rt-staff@example.invalid', 'rt-deputy@example.invalid');

select create_tenant_with_owner('Başka Firma', 'rt-test-b', '00000000-0000-4000-a000-0000000029b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('rt-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('rt-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('rt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000029a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('rt-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000029a2', (select id from public.departments where tenant_id = pg_temp.tid('rt-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000029a1'),
  ('50000000-0000-4000-a000-0000000029a3', (select id from public.departments where tenant_id = pg_temp.tid('rt-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000029a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000029a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000029a1'),
  ('50000000-0000-4000-a000-0000000029a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000029a2'),
  ('50000000-0000-4000-a000-0000000029a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000029a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;



insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000029a3', 'DP', 'Can', 'Öztürk', current_date, 'indefinite', '00000000-0000-4000-a000-0000000029a4');

insert into public.flows (tenant_id, name) values (pg_temp.tid('rt-test-a'), 'Tutarlı talep');
create temp table ctx (flow uuid, run uuid, auto uuid, d1 uuid, d2 uuid, d3 uuid);
grant all on ctx to public;
insert into ctx (flow) select id from public.flows where name = 'Tutarlı talep';
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select pg_temp.tid('rt-test-a'), (select flow from ctx), 'published', 1,
  '{"start": "kural", "form": {"duplicate_minutes": 0, "fields": [{"key": "tutar", "label": "Tutar", "type": "money", "required": true}]},
    "nodes": {
    "kural": {"type": "rules", "pass": "onay", "reject": "ret",
      "checks": [{"id": "A", "label": "Asgari tutar", "ok": {"op": "gte", "args": [{"var": "input.tutar"}, 100]}}]},
    "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
    "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}'::jsonb, now();
create temp table counts as select (select count(*) from public.flow_runs) as runs,
  (select count(*) from public.notifications) as notices, (select count(*) from private.outbox) as mails;
grant select on counts to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select is(public.check_request(pg_temp.tid('rt-test-a'), (select flow from ctx), '{"tutar": 500}') -> 'rules' -> 0 ->> 'ok',
  'true', 'met rule before sending');
select is(public.check_request(pg_temp.tid('rt-test-a'), (select flow from ctx), '{"tutar": 500}') -> 'approvers',
  '["Selin Koç"]'::jsonb, 'first approver before sending');
select is(public.check_request(pg_temp.tid('rt-test-a'), (select flow from ctx), '{"tutar": 50}') -> 'rules' -> 0 ->> 'ok',
  'false', 'unmet rule before sending');
reset role;
select ok((select c.runs = (select count(*) from public.flow_runs) and c.notices = (select count(*) from public.notifications)
  and c.mails = (select count(*) from private.outbox) from counts c), 'a check leaves nothing behind');

update ctx set run = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 500}');
update ctx set auto = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 500}');
update public.flow_runs set trigger = 'manual' where id = (select auto from ctx);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select public.send_request_message((select run from ctx), 'Fişleri ekledim.');
select public.send_request_message((select run from ctx), 'Bir de not.');
select throws_ok('select public.send_request_message((select auto from ctx), ''x'')', '42501', null,
  'no conversation on an automatic flow');
select public.remind_request((select run from ctx));
select throws_ok('select public.remind_request((select run from ctx))', '22023', null, 'one reminder a day');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a2');
select is((select count(*)::int from public.request_messages((select run from ctx)) where not mine), 2, 'approver reads it');
select is((select count(*)::int from public.notifications where run_id = (select run from ctx) and kind = 'request_message'),
  1, 'one unread message notice');
select throws_ok('select public.remind_request((select run from ctx))', '42501', null, 'only the requester reminds');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a4');
select throws_ok('select * from public.request_messages((select run from ctx))', '42501', null, 'colleague cannot read');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029b0');
select throws_ok('select public.send_request_message((select run from ctx), ''x'')', '42501', null, 'another firm cannot write');

-- Delegation.
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a2');
select throws_ok('select public.set_delegation(pg_temp.tid(''rt-test-a''), true)', '22023', null, 'no deputy, no switch');
reset role;
update public.employees set deputy_employee_id = pg_temp.emp('DP') where id = pg_temp.emp('MD');
update public.employees set deputy_employee_id = pg_temp.emp('MD') where id = pg_temp.emp('DP');
set local role authenticated;
select public.set_delegation(pg_temp.tid('rt-test-a'), true);
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a4');
select public.set_delegation(pg_temp.tid('rt-test-a'), true);
reset role;
update ctx set d1 = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 500}');
select is((select approver_employee_id from public.flow_approvals where run_id = (select d1 from ctx)), pg_temp.emp('DP'),
  'the deputy is asked, one hop even when both are away');
update ctx set d2 = private.flow_start((select flow from ctx), pg_temp.emp('DP'), null, '{"tutar": 500}');
update public.employees set manager_employee_id = pg_temp.emp('MD') where id = pg_temp.emp('DP');
update ctx set d3 = private.flow_start((select flow from ctx), pg_temp.emp('DP'), null, '{"tutar": 500}');
select is((select approver_employee_id from public.flow_approvals where run_id = (select d3 from ctx)), pg_temp.emp('MD'),
  'a deputy never decides their own request');

-- Drafts.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
insert into public.request_drafts (tenant_id, employee_id, flow_id, input)
values (pg_temp.tid('rt-test-a'), pg_temp.emp('ST'), (select flow from ctx), '{"tutar": "4"}');
select is((select count(*)::int from public.request_drafts), 1, 'writer reads the draft');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a0');
select is((select count(*)::int from public.request_drafts), 0, 'the owner does not');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029b0');
select throws_ok('insert into public.request_drafts (tenant_id, employee_id, flow_id, input) values (pg_temp.tid(''rt-test-a''), pg_temp.emp(''ST''), (select flow from ctx), ''{}'')',
  '42501', null, 'nobody writes a draft for another');
reset role;
-- A task goes to the deputy too.
insert into public.flows (tenant_id, name) values (pg_temp.tid('rt-test-a'), 'Görevli');
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select f.tenant_id, f.id, 'published', 1,
  '{"start": "a", "nodes": {"a": {"type": "task", "assignee": [{"kind": "manager"}], "title": "Kartı teslim al", "next": "ok"},
    "ok": {"type": "end", "outcome": "approved"}}}'::jsonb, now()
from public.flows f where f.name = 'Görevli';
update public.employees set manager_employee_id = pg_temp.emp('MD') where id = pg_temp.emp('ST');
select private.flow_start(f.id, pg_temp.emp('ST'), null, '{}') from public.flows f where f.name = 'Görevli';
select is((select t.assignee_employee_id from public.flow_tasks t where t.tenant_id = pg_temp.tid('rt-test-a')), pg_temp.emp('DP'),
  'the deputy gets the task');

-- A finished request can still be read, but the requester has nobody to write to.
update public.flow_approvals set status = 'cancelled' where run_id = (select run from ctx);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select throws_ok('select public.send_request_message((select run from ctx), ''x'')', '22023', null, 'nobody left to read it');
reset role;

-- Anonymising a card: the leaver's message, draft and switch are gone.
update public.tenants set employee_retention_years = 1 where id = pg_temp.tid('rt-test-a');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', hire_date = date '2023-01-01', leave_date = date '2024-01-01', leave_reason = '03'
  where id in (pg_temp.emp('ST'), pg_temp.emp('DP'));
select set_config('motivera.st', pg_temp.emp('ST')::text, true), set_config('motivera.dp', pg_temp.emp('DP')::text, true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a0');
select public.anonymize_employee(current_setting('motivera.st')::uuid);
select public.anonymize_employee(current_setting('motivera.dp')::uuid);
reset role;
select is((select count(*)::int from private.request_messages where author_employee_id = current_setting('motivera.st')::uuid)
  + (select count(*)::int from public.request_drafts where employee_id = current_setting('motivera.st')::uuid)
  + (select count(*)::int from private.approval_delegations where employee_id = current_setting('motivera.dp')::uuid),
  0, 'anonymising a card removes its messages, drafts and switch');

select * from finish();
rollback;
