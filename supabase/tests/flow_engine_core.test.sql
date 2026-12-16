-- Flow engine core (F2.1): versions, publish checks, runs, waits, retries, outbox, isolation.
-- Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000012a0', 'fe-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000012a1', 'fe-member-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000012b0', 'fe-owner-b@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'fe-test-a', '00000000-0000-4000-a000-0000000012a0');
select create_tenant_with_owner('Trakya Tekstil', 'fe-test-b', '00000000-0000-4000-a000-0000000012b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000012a1' from public.tenants where slug = 'fe-test-a';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

-- Fixture flows of A (as postgres): "Avans" is the small salary advance rule of EK-2 step 6.
insert into public.flows (id, tenant_id, name)
select '30000000-0000-4000-a000-0000000012a1', id, 'Avans' from public.tenants where slug = 'fe-test-a';
insert into public.flows (id, tenant_id, name)
select '30000000-0000-4000-a000-0000000012a2', id, 'Hatırlatma' from public.tenants where slug = 'fe-test-a';
insert into public.flows (id, tenant_id, name)
select '30000000-0000-4000-a000-0000000012a3', id, 'Kırık' from public.tenants where slug = 'fe-test-a';
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select '40000000-0000-4000-a000-0000000012a1', tenant_id, id, $j${
  "start": "oran",
  "nodes": {
    "oran": {"type": "compute", "assign": {
      "ratio": {"op": "mul", "args": [{"op": "div", "args": [{"var": "input.amount"}, {"var": "input.net_salary"}]}, 100]}},
      "next": "karar"},
    "karar": {"type": "condition", "branches": [
        {"when": {"op": "gt", "args": [{"var": "input.amount"}, {"param": "P-12"}]}, "next": "ret"},
        {"when": {"op": "lte", "args": [{"var": "vars.ratio"}, {"param": "P-11"}]}, "next": "bildir"}],
      "else": "ret"},
    "bildir": {"type": "notify", "channel": "email", "template": "advance_approved",
      "to": {"var": "input.employee"}, "data": {"tutar": {"var": "input.amount"}}, "next": "onay"},
    "onay": {"type": "end", "outcome": "approved"},
    "ret": {"type": "end", "outcome": "rejected"}
  }}$j$::jsonb
from public.flows where id = '30000000-0000-4000-a000-0000000012a1';
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select '40000000-0000-4000-a000-0000000012a2', tenant_id, id, $j${
  "start": "bekle",
  "nodes": {
    "bekle": {"type": "wait", "seconds": 3600, "next": "son"},
    "son": {"type": "end", "outcome": "completed"}
  }}$j$::jsonb
from public.flows where id = '30000000-0000-4000-a000-0000000012a2';
-- Fails after the wait (division by zero), to exercise retries.
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select '40000000-0000-4000-a000-0000000012a3', tenant_id, id, $j${
  "start": "bekle",
  "nodes": {
    "bekle": {"type": "wait", "seconds": 60, "next": "hesap"},
    "hesap": {"type": "compute", "assign": {"x": {"op": "div", "args": [1, 0]}}, "next": "son"},
    "son": {"type": "end", "outcome": "completed"}
  }}$j$::jsonb
from public.flows where id = '30000000-0000-4000-a000-0000000012a3';

-- 1-6: publishing (as owner A, who creates a scratch flow from the client)
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000012a0');
insert into public.flows (id, tenant_id, name)
select '30000000-0000-4000-a000-0000000012a4', id, 'Taslak' from public.tenants where slug = 'fe-test-a';
insert into public.flow_versions (id, tenant_id, flow_id, definition)
select '40000000-0000-4000-a000-0000000012a4', tenant_id, id, '{"start": "x", "nodes": {"x": {"type": "teleport"}}}'
from public.flows where id = '30000000-0000-4000-a000-0000000012a4';
select throws_ok(
  $$select public.publish_flow_version('40000000-0000-4000-a000-0000000012a4')$$,
  '22023', '"x" düğümünün tipi bilinmiyor: teleport', 'publish refuses an unknown node type');
update public.flow_versions set definition = '{"start": "x", "nodes": {"x": {"type": "compute",
  "assign": {"y": {"op": "eval", "args": ["drop table x"]}}, "next": "x"}}}'
where id = '40000000-0000-4000-a000-0000000012a4';
select throws_ok(
  $$select public.publish_flow_version('40000000-0000-4000-a000-0000000012a4')$$,
  '22023', 'Bilinmeyen işlem: eval', 'publish refuses an unknown operator');
select is(public.publish_flow_version('40000000-0000-4000-a000-0000000012a1'), 1, 'a valid draft is published as v1');
select is(public.publish_flow_version('40000000-0000-4000-a000-0000000012a2'), 1, 'another flow starts at v1');
select is(public.publish_flow_version('40000000-0000-4000-a000-0000000012a3'), 1, 'the failing flow publishes too');
update public.flow_versions set definition = '{"start": "x", "nodes": {"x": {"type": "end", "outcome": "rejected"}}}'
where id = '40000000-0000-4000-a000-0000000012a1';
select is((select definition -> 'start' from public.flow_versions where id = '40000000-0000-4000-a000-0000000012a1'),
  '"oran"'::jsonb, 'a published definition cannot be changed');

-- 7-9: isolation
select pg_temp.as_user('00000000-0000-4000-a000-0000000012b0');
select is_empty($$select 1 from public.flows where tenant_id = (select id from public.tenants where slug = 'fe-test-a')$$,
  'another tenant does not see the flows');
select throws_ok(
  $$select public.publish_flow_version((select id from public.flow_versions
    where flow_id = '30000000-0000-4000-a000-0000000012a1'))$$,
  '42501', null, 'another tenant cannot publish');
select pg_temp.as_user('00000000-0000-4000-a000-0000000012a1');
select is_empty($$select 1 from public.flow_versions$$, 'a member without flows.view sees no versions');
reset role;

-- 10-14: a run goes through compute, condition, notify and end in one go
create temp table runs (name text primary key, id uuid);
grant all on runs to public;
insert into runs values ('small', private.flow_start('30000000-0000-4000-a000-0000000012a1', null,
  '00000000-0000-4000-a000-0000000012a0', '{"amount": 8000, "net_salary": 40000, "employee": "e-1"}',
  '{"P-11": 25, "P-12": 10000}'));
insert into runs values ('large', private.flow_start('30000000-0000-4000-a000-0000000012a1', null,
  '00000000-0000-4000-a000-0000000012a0', '{"amount": 12000, "net_salary": 60000, "employee": "e-2"}',
  '{"P-11": 25, "P-12": 10000}'));
select results_eq(
  $$select status, outcome, context -> 'vars' -> 'ratio' from public.flow_runs where id = (select id from runs where name = 'small')$$,
  $$values ('completed', 'approved', '20'::jsonb)$$, 'small advance: ratio 20 ≤ P-11, approved');
select results_eq(
  $$select string_agg(node_id, ',' order by seq) from public.flow_run_steps where run_id = (select id from runs where name = 'small')$$,
  $$values ('oran,karar,bildir,onay')$$, 'every node leaves a numbered step');
select results_eq(
  $$select channel, template, recipient, data from private.outbox where run_id = (select id from runs where name = 'small')$$,
  $$values ('email', 'advance_approved', '"e-1"'::jsonb, '{"tutar": 8000}'::jsonb)$$,
  'notify writes one outbox message with evaluated recipient and data');
select is((select outcome from public.flow_runs where id = (select id from runs where name = 'large')), 'rejected',
  'amount above P-12 takes the reject branch');
select is_empty($$select 1 from private.outbox where run_id = (select id from runs where name = 'large')$$,
  'the rejected run sent nothing');

-- 15-17: a failing start leaves nothing behind; missing parameter; loop limit
select throws_ok(
  $$select private.flow_start('30000000-0000-4000-a000-0000000012a1', null, null,
    '{"amount": 1, "net_salary": 0}', '{"P-11": 25, "P-12": 10000}')$$,
  '22012', null, 'division by zero at start fails the whole start');
select throws_ok(
  $$select private.flow_start('30000000-0000-4000-a000-0000000012a1', null, null,
    '{"amount": 1, "net_salary": 10}', '{}')$$,
  '22023', 'Parametre tanımlı değil: P-12', 'a missing policy parameter is an error, not a silent null');
select throws_ok(
  $$select private.flow_eval('{"op": "lt", "args": ["5", 6]}', '{}')$$,
  '22023', null, 'text and number do not compare');

-- 18-21: waits, the tick, idempotence
insert into runs values ('wait', private.flow_start('30000000-0000-4000-a000-0000000012a2', null, null, '{}'));
select results_eq(
  $$select r.status, r.current_node, j.due_at > now() from public.flow_runs r
    join private.flow_jobs j on j.run_id = r.id where r.id = (select id from runs where name = 'wait')$$,
  $$values ('waiting', 'bekle', true)$$, 'a wait parks the run and queues a job for later');
select is(private.flow_tick(), 0, 'nothing is due yet');
update private.flow_jobs set due_at = now() - interval '1 second' where run_id = (select id from runs where name = 'wait');
-- Version pinning: a new version published while the run waits does not change its ending.
insert into public.flow_versions (tenant_id, flow_id, definition)
select tenant_id, flow_id, '{"start": "x", "nodes": {"x": {"type": "end", "outcome": "rejected"}}}'
from public.flow_versions where id = '40000000-0000-4000-a000-0000000012a2';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000012a0');
select public.publish_flow_version((select id from public.flow_versions
  where flow_id = '30000000-0000-4000-a000-0000000012a2' and status = 'draft'));
reset role;
select private.flow_tick();
select results_eq(
  $$select status, outcome, (select count(*)::int from public.flow_run_steps s where s.run_id = r.id)
    from public.flow_runs r where id = (select id from runs where name = 'wait')$$,
  $$values ('completed', 'completed', 2)$$, 'the due job resumes the run on the version it started with');
select is(private.flow_tick(), 0, 'a done job never runs twice');

-- 22-24: a failing job is retried with backoff, then the run fails and the firm is told
insert into runs values ('broken', private.flow_start('30000000-0000-4000-a000-0000000012a3', null, null, '{}'));
update private.flow_jobs set due_at = now() - interval '1 second' where run_id = (select id from runs where name = 'broken');
select private.flow_tick();
select results_eq(
  $$select j.attempts, j.done_at is null, j.due_at > now() + interval '1 minute', r.status
    from private.flow_jobs j join public.flow_runs r on r.id = j.run_id where r.id = (select id from runs where name = 'broken')$$,
  $$values (1, true, true, 'waiting')$$, 'first failure: retried later, the run still waits, no half step');
update private.flow_jobs set attempts = 4, due_at = now() - interval '1 second'
where run_id = (select id from runs where name = 'broken');
select private.flow_tick();
select results_eq(
  $$select r.status, r.error like '22012%', (select count(*)::int from private.outbox o
      where o.run_id = r.id and o.template = 'flow_failed')
    from public.flow_runs r where id = (select id from runs where name = 'broken')$$,
  $$values ('failed', true, 1)$$, 'fifth failure: the run fails and one flow_failed message is queued');
select is((select max(seq) from public.flow_run_steps where run_id = (select id from runs where name = 'broken')), 1,
  'the failed step left no partial history');

-- 25: a locked tenant's jobs wait
insert into runs values ('locked', private.flow_start('30000000-0000-4000-a000-0000000012a2', null, null, '{}'));
update private.flow_jobs set due_at = now() - interval '1 second' where run_id = (select id from runs where name = 'locked');
update public.tenants set status = 'locked' where slug = 'fe-test-a';
select is(private.flow_tick(), 0, 'jobs of a locked tenant are not run');

-- 26: runs and steps are not readable without flows.view
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000012a1');
select is_empty($$select 1 from public.flow_runs union all select 1 from public.flow_run_steps$$,
  'a member without flows.view sees no runs or steps');
reset role;

select * from finish();
rollback;
