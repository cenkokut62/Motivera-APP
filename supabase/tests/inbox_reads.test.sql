-- Inbox reads. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000029a0', 'rt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a1', 'rt-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a2', 'rt-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a3', 'rt-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000029b0', 'rt-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rt-test-a', '00000000-0000-4000-a000-0000000029a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rt-test-a' and u.email in ('rt-gm@example.invalid', 'rt-mgr@example.invalid', 'rt-staff@example.invalid');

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



create temp table ctx (flow uuid, run uuid, run2 uuid, appr uuid);
grant all on ctx to public;
insert into public.flows (tenant_id, name) select pg_temp.tid('rt-test-a'), 'Zaman çizelgeli';
insert into ctx (flow) select id from public.flows where name = 'Zaman çizelgeli';
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select pg_temp.tid('rt-test-a'), (select flow from ctx), 'published', 1,
  '{"start": "kural", "nodes": {
    "kural": {"type": "rules", "pass": "onay", "reject": "ret", "exception": "onay",
      "checks": [{"id": "A", "label": "Asgari tutar", "ok": {"op": "gte", "args": [{"var": "input.tutar"}, 100]}, "exception": true}]},
    "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
    "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}'::jsonb, now();

update ctx set run = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 500}');
update ctx set run2 = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 50}');

update ctx set appr = (select id from public.flow_approvals where run_id = (select run from ctx));
grant select on ctx to public;
set local role authenticated;

-- The requester (Burak).
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select is(public.request_detail((select run from ctx)) -> 'input' ->> 'tutar', '500', 'requester reads own form');
select ok(public.request_detail((select run from ctx)) -> 'decider' = 'null'::jsonb, 'requester gets no decider context');
select is(public.request_detail((select run from ctx)) -> 'rules' -> 0 ->> 'ok', 'true', 'passed rule is listed');
select is((select count(*)::int from public.my_decisions(pg_temp.tid('rt-test-a'))), 0, 'requester decided nothing');

-- The manager (Selin).
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a2');
select is(public.request_detail((select run from ctx)) -> 'decider' ->> 'department', 'Satış', 'approver sees the department');
select is(jsonb_array_length(public.request_detail((select run from ctx)) -> 'decider' -> 'previous'), 1, 'earlier request of the same kind');
select is((select count(*)::int from public.my_approval_dues(pg_temp.tid('rt-test-a'))), 1, 'one waiting approval');
select public.decide_approval((select appr from ctx), true, 'Uygun');
select is((select note from public.my_decisions(pg_temp.tid('rt-test-a'))), 'Uygun', 'own note in own decisions');

-- Someone else in the firm, and another firm.
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a1');
select throws_ok('select public.request_detail((select run from ctx))', '42501', null, 'unrelated colleague is refused');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029b0');
select throws_ok('select public.request_detail((select run from ctx))', '42501', null, 'another firm is refused');
select is((select count(*)::int from public.my_approval_dues(pg_temp.tid('rt-test-a'))), 0, 'another firm sees no dues');

select * from finish();
rollback;
