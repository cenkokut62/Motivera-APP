-- Approval e-mail links (Faz 3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000030a0', 'al-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000030a1', 'al-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000030a2', 'al-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000030a3', 'al-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000030b0', 'al-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'al-test-a', '00000000-0000-4000-a000-0000000030a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'al-test-a' and u.email in ('al-gm@example.invalid', 'al-mgr@example.invalid', 'al-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'al-test-b', '00000000-0000-4000-a000-0000000030b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('al-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('al-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('al-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000030a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('al-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000030a2', (select id from public.departments where tenant_id = pg_temp.tid('al-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000030a1'),
  ('50000000-0000-4000-a000-0000000030a3', (select id from public.departments where tenant_id = pg_temp.tid('al-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000030a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000030a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000030a1'),
  ('50000000-0000-4000-a000-0000000030a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000030a2'),
  ('50000000-0000-4000-a000-0000000030a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000030a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;




create temp table ctx (flow uuid, run uuid, appr uuid, ob uuid);
insert into public.flows (tenant_id, name) select pg_temp.tid('al-test-a'), 'Bağlantılı';
insert into ctx (flow) select id from public.flows where name = 'Bağlantılı';
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select pg_temp.tid('al-test-a'), (select flow from ctx), 'published', 1,
  '{"start": "onay", "form": {"fields": [{"key": "tutar", "label": "Tutar", "type": "money"}]}, "nodes": {
    "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
    "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}'::jsonb, now();
update ctx set run = private.flow_start((select flow from ctx), pg_temp.emp('ST'), null, '{"tutar": 500}');
update ctx set appr = (select id from public.flow_approvals where run_id = (select run from ctx));
update ctx set ob = (select id from private.outbox where run_id = (select run from ctx) and template = 'approval_requested');

select ok((select ob from ctx) is not null, 'the engine queued the approval mail');
select ok(public.create_approval_link((select ob from ctx), repeat('a', 64)), 'a link is made for the pending approval');
select is((select state from public.approval_link_show(repeat('a', 64))), 'open', 'it shows as open');
select is((select fields -> 0 ->> 'label' from public.approval_link_show(repeat('a', 64))), 'Tutar', 'with the form label');
select is((select approver_name from public.approval_link_show(repeat('a', 64))), 'Selin', 'and who it is for');
select is((select count(*)::int from public.approval_link_show(repeat('b', 64))), 0, 'an unknown link shows nothing');
select throws_ok($$select public.approval_link_decide(repeat('b', 64), true)$$, '42501', null, 'an unknown link cannot decide');

-- the link is for the service only
set local role authenticated;
select throws_ok($$select public.approval_link_show(repeat('a', 64))$$, '42501', null, 'signed-in users cannot call it');
reset role;

select is(public.approval_link_decide(repeat('a', 64), true, 'uygundur'), 'approved', 'the button decides');
select is((select state from public.approval_link_show(repeat('a', 64))), 'closed', 'and the link is closed after');

select * from finish();
rollback;
