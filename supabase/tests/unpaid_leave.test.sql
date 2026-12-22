-- Leave request flow (F4.2). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000040a0', 'ux-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000040a1', 'ux-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000040a2', 'ux-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000040a3', 'ux-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000040b0', 'ux-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ux-test-a', '00000000-0000-4000-a000-0000000040a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ux-test-a' and u.email in ('ux-gm@example.invalid', 'ux-mgr@example.invalid', 'ux-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ux-test-b', '00000000-0000-4000-a000-0000000040b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ux-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ux-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ux-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000040a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ux-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000040a2', (select id from public.departments where tenant_id = pg_temp.tid('ux-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000040a1'),
  ('50000000-0000-4000-a000-0000000040a3', (select id from public.departments where tenant_id = pg_temp.tid('ux-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000040a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000040a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000040a1'),
  ('50000000-0000-4000-a000-0000000040a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000040a2'),
  ('50000000-0000-4000-a000-0000000040a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000040a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





create temp table ctx (policy uuid, flow uuid, r1 uuid, r2 uuid, r3 uuid, r4 uuid, r5 uuid, appr uuid);
grant all on ctx to public;
insert into ctx default values;


-- the firm: policy and flow from the templates
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000040a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('ux-test-a'), 'unpaid_leave', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)));
update ctx set flow = public.create_flow_from_template(pg_temp.tid('ux-test-a'), 'unpaid_leave', null);
select ok(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))) is null, 'the template is a valid flow');
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
reset role;
update public.flow_versions set definition = jsonb_set(definition, '{form,duplicate_minutes}', '0') where flow_id = (select flow from ctx);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000040a3');
update ctx set r1 = public.start_request(pg_temp.tid('ux-test-a'), (select flow from ctx),
  '{"tarih": {"from": "2027-03-01", "to": "2027-03-03"}}');
-- far more than 30 working days
update ctx set r2 = public.start_request(pg_temp.tid('ux-test-a'), (select flow from ctx),
  '{"tarih": {"from": "2027-04-05", "to": "2027-06-30"}}');
-- touches the first request
update ctx set r3 = public.start_request(pg_temp.tid('ux-test-a'), (select flow from ctx),
  '{"tarih": {"from": "2027-03-03", "to": "2027-03-04"}}');
-- a weekend has no working day
update ctx set r4 = public.start_request(pg_temp.tid('ux-test-a'), (select flow from ctx),
  '{"tarih": {"from": "2027-03-06", "to": "2027-03-07"}}');
reset role;

select is((select status from public.flow_runs where id = (select r1 from ctx)), 'waiting', 'three days wait for the manager');
select is((select outcome from public.flow_runs where id = (select r2 from ctx)), 'rejected', 'a request over the day limit is refused');
select is((select outcome from public.flow_runs where id = (select r3 from ctx)), 'rejected', 'overlapping unpaid requests are refused');
select is((select outcome from public.flow_runs where id = (select r4 from ctx)), 'rejected', 'a weekend is not leave');

update ctx set appr = (select id from public.flow_approvals where run_id = (select r1 from ctx));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000040a2');
select is(public.decide_approval((select appr from ctx), true, null), 'approved', 'the manager approves');
reset role;
select is((select count(*)::int from public.leave_entries where run_id = (select r1 from ctx)), 0, 'the annual leave ledger is untouched');

select * from finish();
rollback;
