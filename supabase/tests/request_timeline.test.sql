-- Request timeline (F3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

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

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select is((select string_agg(kind, ',' order by ord) from public.request_timeline((select run from ctx)) with ordinality as t(at, kind, actor_name, detail, ord)),
  'started,rules_passed,approval_requested', 'the requester sees the start, the check and the waiting approval');
select is((select actor_name from public.request_timeline((select run from ctx)) where kind = 'approval_requested'), 'Selin Koç',
  'and who must decide');
select is((select string_agg(kind, ',' order by ord) from public.request_timeline((select run2 from ctx)) with ordinality as t(at, kind, actor_name, detail, ord)),
  'started,rules_failed,exception_offered', 'a failed check offers an exception');
select is((select detail -> 'violations' -> 0 ->> 'label' from public.request_timeline((select run2 from ctx)) where kind = 'rules_failed'),
  'Asgari tutar', 'with the rule that failed');

-- the rule behind the violation (mobile opens the policy from it)
select is((select detail -> 'violations' -> 0 ? 'rule_code' from public.request_timeline((select run2 from ctx)) where kind = 'rules_failed'),
  false, 'no rule when the check reads no policy value');
reset role;
insert into public.policies (id, tenant_id, name)
values ('55000000-0000-4000-a000-0000000029a1', pg_temp.tid('rt-test-a'), 'Avans Yönetmeliği');
insert into public.policy_versions (id, tenant_id, policy_id, status, version, published_at)
values ('56000000-0000-4000-a000-0000000029a1', pg_temp.tid('rt-test-a'), '55000000-0000-4000-a000-0000000029a1', 'archived', 3, now());
insert into public.policy_parameters (tenant_id, policy_version_id, code, label, type, value, sort)
values (pg_temp.tid('rt-test-a'), '56000000-0000-4000-a000-0000000029a1', 'P-09', 'Asgari tutar', 'number', '100', 1);
update public.flow_runs set policy_version_id = '56000000-0000-4000-a000-0000000029a1' where id = (select run2 from ctx);
create temp table defs as select id, definition from public.flow_versions where id = (select flow_version_id from public.flow_runs where id = (select run2 from ctx));
alter table public.flow_versions disable trigger user;
update public.flow_versions set definition = replace(definition::text, '100]', '{"param": "P-09"}]')::jsonb where id = (select id from defs);
alter table public.flow_versions enable trigger user;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select is((select detail -> 'violations' -> 0 ->> 'rule_code' from public.request_timeline((select run2 from ctx)) where kind = 'rules_failed'),
  'P-09', 'the rule is read from the only policy value of the check');
select is((select (detail -> 'violations' -> 0 ->> 'policy_version') || (detail -> 'violations' -> 0 ->> 'policy_id')
  from public.request_timeline((select run2 from ctx)) where kind = 'rules_failed'),
  '355000000-0000-4000-a000-0000000029a1', 'with the version the request was checked with and the policy');
reset role;
update public.policies set employee_visible = false where id = '55000000-0000-4000-a000-0000000029a1';
set local role authenticated;
select is((select detail -> 'violations' -> 0 ? 'policy_id' from public.request_timeline((select run2 from ctx)) where kind = 'rules_failed'),
  false, 'a policy closed to employees gives no link');

-- the colleague with no part in it
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a1');
select throws_ok($$select * from public.request_timeline((select run from ctx))$$, '42501', null, 'others cannot see it');

-- the approver decides, then reads
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a2');
select is((select count(*)::int from public.request_timeline((select run from ctx))), 3, 'the approver reads it');
select is(public.decide_approval((select appr from ctx), true, 'tamam'), 'approved', 'the approver approves');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a3');
select is((select string_agg(kind, ',' order by ord) from public.request_timeline((select run from ctx)) with ordinality as t(at, kind, actor_name, detail, ord) where kind in ('approval_approved', 'finished')),
  'approval_approved,finished', 'the decision and the end are on the line');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a0');
select is((select count(*)::int from public.request_timeline((select run2 from ctx))), 3, 'flows.view reads it');
reset role;

select * from finish();
rollback;
