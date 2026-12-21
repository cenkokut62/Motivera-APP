-- Flow test mode (F2.9a): a simulated run leaves nothing behind. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000024a0', 'tm-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000024a1', 'tm-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000024a2', 'tm-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000024a3', 'tm-staff@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'tm-test-a', '00000000-0000-4000-a000-0000000024a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'tm-test-a' and u.email in ('tm-gm@example.invalid', 'tm-mgr@example.invalid', 'tm-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('tm-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('tm-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('tm-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000024a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('tm-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000024a2', (select id from public.departments where tenant_id = pg_temp.tid('tm-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000024a1'),
  ('50000000-0000-4000-a000-0000000024a3', (select id from public.departments where tenant_id = pg_temp.tid('tm-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000024a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000024a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000024a1'),
  ('50000000-0000-4000-a000-0000000024a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000024a2'),
  ('50000000-0000-4000-a000-0000000024a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000024a3');





-- Flow n: a rules node (A allows exceptions, B does not), exception chain = one manager approval.

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.flows (id, tenant_id, name) values ('30000000-0000-4000-a000-000000002401', pg_temp.tid('tm-test-a'), 'Deneme akışı');

create function pg_temp.def(p_wait boolean) returns jsonb language sql as $f$
  select jsonb_build_object('start', 'kural',
    'form', '{"fields": [{"key": "tutar", "label": "Tutar", "type": "money", "required": true}]}'::jsonb,
    'nodes', jsonb_build_object(
    'kural', '{"type": "rules", "pass": "onay", "reject": "ret", "exception": "onay",
      "checks": [{"id": "A", "label": "Asgari tutar", "ok": {"op": "gte", "args": [{"var": "input.tutar"}, 100]}, "exception": true}]}'::jsonb,
    'onay', jsonb_build_object('type', 'approval', 'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager')),
      'approved', case when p_wait then 'bekle' else 'ok' end, 'rejected', 'ret'),
    'bekle', '{"type": "wait", "seconds": 86400, "next": "ok"}'::jsonb,
    'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb))
$f$;

create function pg_temp.sim(p_def jsonb, p_input jsonb, p_dec jsonb default '{}') returns jsonb language sql as $$
  select public.test_flow('30000000-0000-4000-a000-000000002401', p_def,
    (select id from public.employees where employee_no = 'ST' and tenant_id = pg_temp.tid('tm-test-a')), p_input, p_dec)
$$;
grant execute on function pg_temp.sim(jsonb, jsonb, jsonb) to public;
grant execute on function pg_temp.def(boolean) to public;

create temp table before_counts as select
  (select count(*) from public.flow_runs) runs, (select count(*) from private.outbox) outbox,
  (select count(*) from public.notifications) notes, (select count(*) from public.flows) flows;
grant select on before_counts to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000024a0');

-- 1-3: a plain run approves; the result lists the steps
select is(pg_temp.sim(pg_temp.def(false), '{"tutar": 500}') ->> 'outcome', 'approved', 'a valid request is approved');
select is((select string_agg(x ->> 'node', ',') from jsonb_array_elements(pg_temp.sim(pg_temp.def(false), '{"tutar": 500}') -> 'steps') x),
  'kural,onay,onay,ok', 'steps in order (an approval logs entry and decision)');
select is(pg_temp.sim(pg_temp.def(false), '{"tutar": 500}', '{"onay": false}') ->> 'outcome', 'rejected', 'the approver can be made to reject');

-- 4-5: exception path
select is(pg_temp.sim(pg_temp.def(false), '{"tutar": 50}') ->> 'outcome', 'rejected', 'a failed rule without a requested exception rejects');
select is(pg_temp.sim(pg_temp.def(false), '{"tutar": 50}', '{"kural": true}') ->> 'outcome', 'approved', 'with the exception requested it goes through the chain');

-- 6: waits are skipped
select is(pg_temp.sim(pg_temp.def(true), '{"tutar": 500}') ->> 'outcome', 'approved', 'a wait node is skipped');

-- 7-8: errors come back as a message
select is(pg_temp.sim(pg_temp.def(false), '{}') ->> 'error', 'Tutar: zorunlu alan', 'form validation message');
select is(pg_temp.sim('{"start": "x", "nodes": {}}', '{}') ->> 'error', 'Akışta düğüm yok', 'definition message');

-- 9: nothing was left behind
reset role;
select is((select (runs, outbox, notes, flows)::text from before_counts),
  (select ((select count(*) from public.flow_runs), (select count(*) from private.outbox), (select count(*) from public.notifications), (select count(*) from public.flows))::text),
  'no run, message, notification or flow remains');

-- 10-11: permissions
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000024a3');
select throws_ok($$select pg_temp.sim(pg_temp.def(false), '{"tutar": 500}')$$, '42501', null, 'a person without flows.manage is refused');
select pg_temp.as_user('00000000-0000-4000-a000-0000000024a0');
select is(public.test_flow('30000000-0000-4000-a000-000000002401', pg_temp.def(false), '60000000-0000-4000-a000-000000000001', '{}') ->> 'error',
  'Çalışan bulunamadı', 'an employee outside the firm is refused');
reset role;

select * from finish();
rollback;
