-- Leave request flow (F4.2). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'ex-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'ex-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'ex-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'ex-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'ex-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ex-test-a', '00000000-0000-4000-a000-0000000045a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ex-test-a' and u.email in ('ex-gm@example.invalid', 'ex-mgr@example.invalid', 'ex-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ex-test-b', '00000000-0000-4000-a000-0000000045b0');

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
select '50000000-0000-4000-a000-0000000045a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ex-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000045a2', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a3', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000045a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





create temp table ctx (policy uuid, flow uuid, r1 uuid, r2 uuid, r3 uuid, r4 uuid, r5 uuid, appr uuid);
grant all on ctx to public;
insert into ctx default values;


-- the firm: policy and flow from the templates
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('ex-test-a'), 'expense', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)));
update ctx set flow = public.create_flow_from_template(pg_temp.tid('ex-test-a'), 'expense', null);
select ok(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))) is null, 'the template is a valid flow');
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
reset role;
update public.flow_versions set definition = jsonb_set(definition, '{form,duplicate_minutes}', '0') where flow_id = (select flow from ctx);

update public.departments set manager_employee_id = pg_temp.emp('GM') where id = (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a'));

-- the receipt: an object of the person in request-files
create temp table fx (n int, p text);
grant all on fx to public;
insert into fx select i, pg_temp.tid('ex-test-a')::text || '/' || pg_temp.emp('ST')::text || '/' || gen_random_uuid()::text || '.pdf' from generate_series(1, 5) i;
insert into storage.objects (bucket_id, name, owner) select 'request-files', p, null from fx;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
update ctx set r1 = public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Yemek', 'tarih', (current_date - 3)::text, 'tutar', 800, 'fatura', (select p from fx where n = 1)));
update ctx set r2 = public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Konaklama', 'tarih', (current_date - 3)::text, 'tutar', 4000, 'fatura', (select p from fx where n = 2)));
update ctx set r3 = public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Ulaşım', 'tarih', (current_date - 3)::text, 'tutar', 9000, 'fatura', (select p from fx where n = 3)));
update ctx set r4 = public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Yemek', 'tarih', (current_date - 90)::text, 'tutar', 100, 'fatura', (select p from fx where n = 4)));
update ctx set r5 = public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Yemek', 'tarih', (current_date + 2)::text, 'tutar', 100, 'fatura', (select p from fx where n = 5)));
select throws_ok($$select public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx),
  jsonb_build_object('tur', 'Yemek', 'tarih', (current_date - 1)::text, 'tutar', 100))$$, '22023', null, 'a claim without a receipt is not accepted');
reset role;

select is((select status from public.flow_runs where id = (select r1 from ctx)), 'waiting', 'a small claim waits for the manager');
select is((select outcome from public.flow_runs where id = (select r3 from ctx)), 'rejected', 'a claim over the limit is refused');
select is((select outcome from public.flow_runs where id = (select r4 from ctx)), 'rejected', 'a claim past the filing period is refused');
select is((select outcome from public.flow_runs where id = (select r5 from ctx)), 'rejected', 'a future date is refused');

update ctx set appr = (select id from public.flow_approvals where run_id = (select r1 from ctx));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a2');
select is(public.decide_approval((select appr from ctx), true, null), 'approved', 'the manager approves a small claim');
reset role;
select is((select outcome from public.flow_runs where id = (select r1 from ctx)), 'approved', 'and it ends approved');

update ctx set appr = (select id from public.flow_approvals where run_id = (select r2 from ctx));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a2');
select public.decide_approval((select appr from ctx), true, null);
reset role;
select is((select status from public.flow_runs where id = (select r2 from ctx)), 'waiting', 'a big claim goes on to the department head');

select * from finish();
rollback;
