-- Ready flow templates (F2.9b): salary advance template end to end. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000025a0', 'tf-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000025a1', 'tf-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000025a2', 'tf-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000025a3', 'tf-staff@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'tf-test-a', '00000000-0000-4000-a000-0000000025a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'tf-test-a' and u.email in ('tf-gm@example.invalid', 'tf-mgr@example.invalid', 'tf-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('tf-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('tf-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('tf-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000025a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('tf-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000025a2', (select id from public.departments where tenant_id = pg_temp.tid('tf-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000025a1'),
  ('50000000-0000-4000-a000-0000000025a3', (select id from public.departments where tenant_id = pg_temp.tid('tf-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000025a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000025a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000025a1'),
  ('50000000-0000-4000-a000-0000000025a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000025a2'),
  ('50000000-0000-4000-a000-0000000025a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000025a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create function pg_temp.sim(p_flow uuid, p_input jsonb) returns jsonb language sql as $$
  select public.test_flow(p_flow, (select definition from public.flow_versions where flow_id = p_flow), pg_temp.emp('ST'), p_input)
$$;
grant execute on function pg_temp.sim(uuid, jsonb) to public;
create temp table ctx (flow uuid);
grant all on ctx to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000025a0');

-- 1: no published policy yet
select throws_ok($$select public.create_flow_from_template(pg_temp.tid('tf-test-a'), 'salary_advance', null)$$, '22023',
  'Önce Yönetmelikler ekranından bu şablonun yönetmeliğini oluşturup yayınlayın', 'the policy comes first');
insert into ctx (flow) select public.create_policy_from_template(pg_temp.tid('tf-test-a'), 'advance', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select flow from ctx)));
delete from ctx;

-- 2: permission
select pg_temp.as_user('00000000-0000-4000-a000-0000000025a3');
select throws_ok($$select public.create_flow_from_template(pg_temp.tid('tf-test-a'), 'salary_advance', null)$$, '42501', null, 'staff cannot copy a template');
select pg_temp.as_user('00000000-0000-4000-a000-0000000025a0');

-- 3-5: copy
insert into ctx select public.create_flow_from_template(pg_temp.tid('tf-test-a'), 'salary_advance', null);
select isnt((select flow from ctx), null, 'the template is copied into a flow');
select is((select count(*)::int from public.flow_versions v join public.flows f on f.id = v.flow_id
  where f.id = (select flow from ctx) and v.status = 'draft' and f.policy_id is not null and public.check_flow_definition(v.definition) is null),
  1, 'a valid draft tied to the policy');
select throws_ok($$select public.create_flow_from_template(pg_temp.tid('tf-test-a'), 'salary_advance', null)$$, '23505', null, 'same name twice is refused');

-- 6: salary needs the payroll switch
select is(pg_temp.sim((select flow from ctx), '{"tutar": 2000, "taksit": 1}') ->> 'error',
  'Ücret ve banka bilgileri kapalı, maaş okunamaz', 'salary stays closed until the firm opens payroll data');
reset role;
update public.tenants set payroll_data_enabled = true where id = pg_temp.tid('tf-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000025a0');
select public.set_employee_salary(pg_temp.emp('ST'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);

-- 7-9: scenarios (net 40000; auto-approval limit 25% = 10000 TL)
select is(pg_temp.sim((select flow from ctx), '{"tutar": 2000, "taksit": 1}') ->> 'outcome', 'approved', 'a small request is approved automatically');
select is(pg_temp.sim((select flow from ctx), '{"tutar": 30000, "taksit": 2}') ->> 'outcome', 'rejected', 'above the salary ratio limit it is rejected');
select is(pg_temp.sim((select flow from ctx), '{"tutar": 500, "taksit": 1}') ->> 'error', 'Avans tutarı: en az 1000 olabilir', 'form minimum comes from the policy');
reset role;

select * from finish();
rollback;
