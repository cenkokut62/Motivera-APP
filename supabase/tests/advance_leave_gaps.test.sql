-- Approval time and payment day from the policy, manual close, leave types the firm fills in, team calendar.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000042a0', 'al-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a1', 'al-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a2', 'al-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a3', 'al-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000042b0', 'al-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'al-test-a', '00000000-0000-4000-a000-0000000042a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'al-test-a' and u.email in ('al-gm@example.invalid', 'al-mgr@example.invalid', 'al-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'al-test-b', '00000000-0000-4000-a000-0000000042b0');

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
select '50000000-0000-4000-a000-0000000042a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('al-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000042a2', (select id from public.departments where tenant_id = pg_temp.tid('al-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a3', (select id from public.departments where tenant_id = pg_temp.tid('al-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000042a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000042a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a2'),
  ('50000000-0000-4000-a000-0000000042a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000042a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





create temp table ctx (policy uuid, flow uuid, r1 uuid);
grant all on ctx to public;
insert into ctx default values;

-- a leave type whose length the firm enters
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('al-test-a'), 'adoption_leave', null);
select throws_ok($$select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)))$$,
  '22023', 'Boş bırakılan kural değerlerini girin', 'no length, no publishing');
update public.policy_parameters set value = '8' where code = 'E-01'
  and policy_version_id = (select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx));
select lives_ok($$select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)))$$,
  'entered, so it publishes');
update ctx set flow = public.create_flow_from_template(pg_temp.tid('al-test-a'), 'adoption_leave', null);
select lives_ok($$select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)))$$, 'the flow publishes');
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a3');
update ctx set r1 = public.start_request(pg_temp.tid('al-test-a'), (select flow from ctx),
  '{"tarih": {"from": "2027-03-01", "to": "2027-03-10"}}');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('al-test-a'), '2027-03-01', '2027-03-31')), 1, 'own days');
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a2');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('al-test-a'), '2027-03-01', '2027-03-31')), 1, 'the manager sees the report');
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a1');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('al-test-a'), '2027-03-01', '2027-03-31')), 0, 'two levels up does not');
reset role;

-- approval time from the policy value
select is((private.flow_sla_node('{"sla": {"hours": {"param": "P-13"}}}', '{"params": {"P-13": 24}}') #>> '{sla,hours}')::numeric, 24::numeric, 'read from the run');
select lives_ok($$select private.flow_validate('{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "sla": {"hours": {"param": "P-13"}}, "approved": "e", "rejected": "e"}, "e": {"type": "end", "outcome": "approved"}}}')$$, 'a valid approval time');
select is((select count(*)::int from public.flow_templates where key like 'advance%' and definition::text like '%{"param": "P-13"}%'),
  (select count(*)::int from public.flow_templates where key like 'advance%'), 'every advance template takes it from the policy');

-- payment day and the notice to the advance team
insert into public.flows (id, tenant_id, name) values ('30000000-0000-4000-a000-000000004201', pg_temp.tid('al-test-a'), 'Avans');
insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
values (pg_temp.tid('al-test-a'), '30000000-0000-4000-a000-000000004201', '{"start": "e", "nodes": {"e": {"type": "end", "outcome": "approved"}}}', 'published', 1, now());
update ctx set r1 = private.flow_start('30000000-0000-4000-a000-000000004201', pg_temp.emp('ST'), null, '{}', '{"P-16": 5}');
insert into public.advances (tenant_id, employee_id, run_id, amount, installments)
select pg_temp.tid('al-test-a'), pg_temp.emp('ST'), r1, 1000, 2 from ctx;
select ok((select pay_by > current_date + 4 from public.advances where run_id = (select r1 from ctx)), 'due in five working days');
select is(private.run_advance_payments(current_date + 60), 1, 'late once');
select is(private.run_advance_payments(current_date + 61), 0, 'and only once');

-- closing by hand
update public.advances set status = 'paid', paid_on = current_date where run_id = (select r1 from ctx);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a0');
select throws_ok($$select public.close_advance((select id from public.advances where run_id = (select r1 from ctx)), 'Mahsup edildi')$$,
  '55000', null, 'an ordinary open advance stays');
reset role;
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('ST');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a0');
select lives_ok($$select public.close_advance((select id from public.advances where run_id = (select r1 from ctx)), 'Mahsup edildi')$$,
  'a departed person''s advance is closed by hand');
reset role;

select * from finish();
rollback;
