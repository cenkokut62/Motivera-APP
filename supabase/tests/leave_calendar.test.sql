-- Leave calendar and overlap check (F4.3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000035a0', 'lc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000035a1', 'lc-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000035a2', 'lc-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000035a3', 'lc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000035b0', 'lc-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'lc-test-a', '00000000-0000-4000-a000-0000000035a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'lc-test-a' and u.email in ('lc-gm@example.invalid', 'lc-mgr@example.invalid', 'lc-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'lc-test-b', '00000000-0000-4000-a000-0000000035b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('lc-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('lc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('lc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000035a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('lc-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000035a2', (select id from public.departments where tenant_id = pg_temp.tid('lc-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000035a1'),
  ('50000000-0000-4000-a000-0000000035a3', (select id from public.departments where tenant_id = pg_temp.tid('lc-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000035a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000035a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000035a1'),
  ('50000000-0000-4000-a000-0000000035a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000035a2'),
  ('50000000-0000-4000-a000-0000000035a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000035a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;






create temp table ctx (policy uuid, flow uuid, r1 uuid, r2 uuid, r3 uuid, appr uuid);
grant all on ctx to public;
insert into ctx default values;

-- ST has 20 days from today on
insert into public.leave_entries (tenant_id, employee_id, kind, days, on_date)
values (pg_temp.tid('lc-test-a'), pg_temp.emp('ST'), 'opening', 20, current_date);

-- the firm: policy and flow from the templates
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('lc-test-a'), 'annual_leave', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)));
update ctx set flow = public.create_flow_from_template(pg_temp.tid('lc-test-a'), 'annual_leave', null);
select ok(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))) is null, 'the template is a valid flow');
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
reset role;

-- working days: Mon-Wed = 3, a weekend = 0
select is(private.leave_work_days(pg_temp.tid('lc-test-a'), pg_temp.emp('ST'), date '2027-03-01', date '2027-03-03'), 3.0, 'Monday to Wednesday is three days');
select is(private.leave_work_days(pg_temp.tid('lc-test-a'), pg_temp.emp('ST'), date '2027-03-06', date '2027-03-07'), 0.0, 'a weekend is none');


update public.flow_versions set definition = jsonb_set(definition, '{form,duplicate_minutes}', '0') where flow_id = (select flow from ctx);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a3');
update ctx set r1 = public.start_request(pg_temp.tid('lc-test-a'), (select flow from ctx), '{"tarih": {"from": "2027-03-01", "to": "2027-03-03"}, "sure": "Tam gün"}');
update ctx set r2 = public.start_request(pg_temp.tid('lc-test-a'), (select flow from ctx), '{"tarih": {"from": "2027-03-03", "to": "2027-03-04"}, "sure": "Tam gün"}');
update ctx set r3 = public.start_request(pg_temp.tid('lc-test-a'), (select flow from ctx), '{"tarih": {"from": "2027-03-08", "to": "2027-03-09"}, "sure": "Tam gün"}');
reset role;

select is((select status from public.flow_runs where id = (select r1 from ctx)), 'waiting', 'the first request waits');
select is((select outcome from public.flow_runs where id = (select r2 from ctx)), 'rejected', 'a request touching the same dates is rejected');
select is((select status from public.flow_runs where id = (select r3 from ctx)), 'waiting', 'a request on other dates waits');

-- the calendar: the firm owner sees both open requests, as waiting
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('lc-test-a'), date '2027-03-01', date '2027-03-31')), 2, 'the owner sees two leaves in March');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('lc-test-a'), date '2027-03-01', date '2027-03-31') where pending and from_date = date '2027-03-01' and to_date = date '2027-03-03'), 1, 'still waiting, with its dates');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid('lc-test-a'), date '2027-04-01', date '2027-04-30')), 0, 'April is empty');
select throws_ok($$select * from public.leave_calendar(pg_temp.tid('lc-test-a'), date '2027-01-01', date '2027-12-31')$$, '22023', null, 'a range over three months is refused');
reset role;

select * from finish();
rollback;
