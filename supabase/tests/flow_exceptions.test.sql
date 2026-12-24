-- Rule checks and exception requests (F2.6; doc §8.3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000022a0', 'ex-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000022a1', 'ex-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000022a2', 'ex-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000022a3', 'ex-staff@example.invalid');
select create_tenant_with_owner('İstisna Gıda', 'ex-test-a', '00000000-0000-4000-a000-0000000022a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ex-test-a' and u.email in ('ex-gm@example.invalid', 'ex-mgr@example.invalid', 'ex-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ex-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ex-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ex-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000022a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ex-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000022a2', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000022a1'),
  ('50000000-0000-4000-a000-0000000022a3', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000022a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000022a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000022a1'),
  ('50000000-0000-4000-a000-0000000022a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000022a2'),
  ('50000000-0000-4000-a000-0000000022a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000022a3');



create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

-- Flow n: a rules node (A allows exceptions, B does not), exception chain = one manager approval.
create function pg_temp.mkflow(n int, p_with_exception boolean) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000220' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('ex-test-a'), 'Kurallı ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('ex-test-a'), v_flow, jsonb_build_object('start', 'kural', 'nodes', jsonb_build_object(
    'kural', jsonb_build_object('type', 'rules', 'pass', 'ok', 'reject', 'ret', 'wait_hours', 48,
      'checks', '[{"id": "A", "label": "Asgari tutar", "ok": {"op": "gte", "args": [{"var": "input.tutar"}, 100]},
        "detail": {"var": "input.tutar"}, "exception": true},
       {"id": "B", "label": "Açık avans yok", "ok": {"op": "eq", "args": [{"var": "input.acik"}, false]}, "exception": false}]'::jsonb)
      || case when p_with_exception then '{"exception": "onay"}'::jsonb else '{}' end,
    'onay', jsonb_build_object('type', 'approval', 'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager')),
      'approved', 'ok', 'rejected', 'ret'),
    'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
    'published', 1, now());
end $f$;
select pg_temp.mkflow(1, true);
select pg_temp.mkflow(2, false);

-- 1-2: all satisfied passes straight; the run ends approved
select set_config('ex.r1', private.flow_start('30000000-0000-4000-a000-000000002201', pg_temp.emp('ST'), null, '{"tutar": 500, "acik": false}')::text, true);
select is((select outcome from public.flow_runs where id = current_setting('ex.r1')::uuid), 'approved', 'no violation passes');
select is((select count(*) from public.flow_exceptions where run_id = current_setting('ex.r1')::uuid), 0::bigint, 'and nothing is offered');

-- 3-4: a violation that allows exceptions waits for the requester
select set_config('ex.r2', private.flow_start('30000000-0000-4000-a000-000000002201', pg_temp.emp('ST'), null, '{"tutar": 50, "acik": false}')::text, true);
select is((select status || ':' || current_node from public.flow_runs where id = current_setting('ex.r2')::uuid), 'waiting:kural', 'the run waits at the rules node');
select is((select data -> 'violations' -> 0 ->> 'detail' from public.notifications where kind = 'exception_offered' and run_id = current_setting('ex.r2')::uuid), '50',
  'the requester is told which rule failed and with which value');
select is((select (n.data ->> 'due_at')::timestamptz from public.notifications n where n.kind = 'exception_offered' and n.run_id = current_setting('ex.r2')::uuid),
  (select due_at from public.flow_exceptions where run_id = current_setting('ex.r2')::uuid), 'and until when to decide');

-- 5-6: a violation that does not allow exceptions rejects at once, with reasons
select set_config('ex.r3', private.flow_start('30000000-0000-4000-a000-000000002201', pg_temp.emp('ST'), null, '{"tutar": 50, "acik": true}')::text, true);
select is((select outcome from public.flow_runs where id = current_setting('ex.r3')::uuid), 'rejected', 'a rule without exceptions rejects');
select is((select jsonb_array_length(data -> 'violations') from public.notifications where kind = 'rules_rejected' and run_id = current_setting('ex.r3')::uuid),
  2, 'the rejection names both failed rules');

-- 7: no exception branch: rejected
select set_config('ex.r4', private.flow_start('30000000-0000-4000-a000-000000002202', pg_temp.emp('ST'), null, '{"tutar": 50, "acik": false}')::text, true);
select is((select outcome from public.flow_runs where id = current_setting('ex.r4')::uuid), 'rejected', 'exceptions off: rejected');

-- 8-12: the requester chooses
select set_config('ex.x2', (select id::text from public.flow_exceptions where run_id = current_setting('ex.r2')::uuid), true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000022a3');
select is((select count(*) from public.my_exceptions(pg_temp.tid('ex-test-a'))), 1::bigint, 'the requester sees the pending choice');
select pg_temp.as_user('00000000-0000-4000-a000-0000000022a2');
select is((select count(*) from public.my_exceptions(pg_temp.tid('ex-test-a'))), 0::bigint, 'someone else does not');
select throws_ok($$select public.answer_exception(current_setting('ex.x2')::uuid, false)$$, '42501', null, 'someone else cannot answer');
select pg_temp.as_user('00000000-0000-4000-a000-0000000022a3');
select throws_ok($$select public.answer_exception(current_setting('ex.x2')::uuid, true, 'kısa')$$, '22023', null, 'a reason is required');
select public.answer_exception(current_setting('ex.x2')::uuid, true, 'Acil bir ihtiyacım var');
reset role;
select is((select status || ':' || current_node from public.flow_runs where id = current_setting('ex.r2')::uuid), 'waiting:onay',
  'the exception chain starts');

-- 13: the approver sees the reason
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000022a2');
select is((select input ->> 'exception_reason' from public.my_approvals(pg_temp.tid('ex-test-a'))), 'Acil bir ihtiyacım var', 'the approver sees the reason');
reset role;

-- 14: giving up rejects
select set_config('ex.r5', private.flow_start('30000000-0000-4000-a000-000000002201', pg_temp.emp('ST'), null, '{"tutar": 50, "acik": false}')::text, true);
select set_config('ex.x5', (select id::text from public.flow_exceptions where run_id = current_setting('ex.r5')::uuid), true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000022a3');
select public.answer_exception(current_setting('ex.x5')::uuid, false);
reset role;
select is((select outcome from public.flow_runs where id = current_setting('ex.r5')::uuid), 'rejected', 'giving up rejects');

-- 15: no answer in time
select set_config('ex.r6', private.flow_start('30000000-0000-4000-a000-000000002201', pg_temp.emp('ST'), null, '{"tutar": 50, "acik": false}')::text, true);
update public.flow_exceptions set due_at = now() - interval '1 minute' where run_id = current_setting('ex.r6')::uuid;
select is(private.flow_exception_tick(), 1, 'the tick handles the late choice');
select is((select outcome from public.flow_runs where id = current_setting('ex.r6')::uuid), 'rejected', 'and rejects it');

-- 17-18: publish-time checks
select throws_ok($$select private.flow_validate('{"start": "k", "nodes": {"k": {"type": "rules", "pass": "e", "reject": "e",
  "checks": [{"id": "A", "label": "x", "ok": true}, {"id": "A", "label": "y", "ok": true}]}, "e": {"type": "end", "outcome": "approved"}}}')$$,
  '22023', null, 'duplicate rule code');
select throws_ok($$select private.flow_validate('{"start": "k", "nodes": {"k": {"type": "rules", "pass": "e",
  "checks": [{"id": "A", "label": "x", "ok": true}]}, "e": {"type": "end", "outcome": "approved"}}}')$$,
  '22023', null, 'a rules node needs a reject branch');

select * from finish();
rollback;
