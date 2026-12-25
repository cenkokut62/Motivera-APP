-- Salary advance records (doc §10): request to record, payment, deductions, isolation. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000026a0', 'av-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a1', 'av-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a2', 'av-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a3', 'av-staff@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'av-test-a', '00000000-0000-4000-a000-0000000026a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'av-test-a' and u.email in ('av-gm@example.invalid', 'av-mgr@example.invalid', 'av-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('av-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('av-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('av-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000026a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('av-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000026a2', (select id from public.departments where tenant_id = pg_temp.tid('av-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000026a1'),
  ('50000000-0000-4000-a000-0000000026a3', (select id from public.departments where tenant_id = pg_temp.tid('av-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000026a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000026a1', 'GM', 'Kemal', 'Arslan', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000026a1'),
  ('50000000-0000-4000-a000-0000000026a2', 'MD', 'Selin', 'Koç', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000026a2'),
  ('50000000-0000-4000-a000-0000000026a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000026a3');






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

-- A second firm, to try reaching across.
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000026b0', 'av-other@example.invalid');
select create_tenant_with_owner('Deneme Yapı', 'av-test-b', '00000000-0000-4000-a000-0000000026b0');
update public.tenants set payroll_data_enabled = true where id = pg_temp.tid('av-test-a');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
insert into ctx (flow) select public.create_policy_from_template(pg_temp.tid('av-test-a'), 'advance', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select flow from ctx)));
delete from ctx;
insert into ctx select public.create_flow_from_template(pg_temp.tid('av-test-a'), 'salary_advance', null);
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
select public.set_employee_salary(pg_temp.emp('ST'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);

-- A request inside every limit opens one record.
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select lives_ok($$select public.start_request(pg_temp.tid('av-test-a'), (select flow from ctx), '{"tutar": 9000, "taksit": 3}')$$, 'staff asks for an advance');
reset role;
create temp table adv as select * from public.advances where tenant_id = pg_temp.tid('av-test-a');
grant select on adv to public;
select is((select amount::text || ' ' || installments || ' ' || status from adv), '9000.00 3 approved', 'the approved request is a record awaiting payment');
select ok(not exists (select 1 from public.advance_installments where tenant_id = pg_temp.tid('av-test-a')), 'no plan before payment');

-- P-04: a second one is refused while the first is open.
update public.flow_runs set started_at = now() - interval '2 hours' where tenant_id = pg_temp.tid('av-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select public.start_request(pg_temp.tid('av-test-a'), (select flow from ctx), '{"tutar": 2000}');
reset role;
select is((select count(*)::int from public.advances where tenant_id = pg_temp.tid('av-test-a')), 1, 'no second record while one is open');
select ok(exists (select 1 from public.flow_run_steps s join public.flow_runs r on r.id = s.run_id where r.tenant_id = pg_temp.tid('av-test-a') and s::text like '%P-04%'), 'it was P-04 that refused it');

-- Reading and writing.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select is((select count(*)::int from public.advances), 1, 'the person sees their own');
select throws_ok($$insert into public.advances (tenant_id, employee_id, amount, installments) values (pg_temp.tid('av-test-a'), pg_temp.emp('ST'), 1, 1)$$, '42501', null, 'no direct writes');
select throws_ok($$select public.pay_advance((select id from adv), current_date, null)$$, '42501', null, 'the person cannot mark their own as paid');
select is((select count(*)::int from public.advance_list(pg_temp.tid('av-test-a'))), 0, 'the list is for those with the permission');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026b0');
select is((select count(*)::int from public.advances), 0, 'another firm reads nothing');
select throws_ok($$select public.pay_advance((select id from adv), current_date, null)$$, '42501', null, 'another firm cannot pay it');
select throws_ok($$select public.add_advance(pg_temp.emp('ST'), 100, 1, current_date, current_date, null)$$, '42501', null, 'another firm cannot add one');

-- Payment builds the plan.
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select throws_ok($$select public.pay_advance((select id from adv), current_date + 1, null)$$, '22023', null, 'not a future payment');
select lives_ok($$select public.pay_advance((select id from adv), current_date, null)$$, 'marked paid');
select is((select string_agg(amount::text, ' ' order by seq) || ' ' || bool_and(month > current_date)::text from public.advance_installments), '3000.00 3000.00 3000.00 true', 'three equal deductions from next month');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026b0');
select is((select count(*)::int from public.advance_installments), 0, 'another firm reads no installment');
select throws_ok($$select public.deduct_advance_installments(array(select id from public.advance_installments union select '00000000-0000-4000-a000-000000000001'::uuid), true)$$, null, null, 'another firm cannot confirm a deduction');
select throws_ok($$select public.cancel_advance((select id from adv), 'Deneme')$$, '42501', null, 'another firm cannot cancel');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a2');
select is((select count(*)::int from public.advances) + (select count(*)::int from public.advance_installments), 0, 'a colleague without the permission reads neither table');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select throws_ok($$update public.advance_installments set deducted_on = current_date$$, '42501', null, 'no direct installment writes');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select is((select remaining from public.advance_list(pg_temp.tid('av-test-a'))), 9000.00, 'the whole amount is open');
select is(public.deduct_advance_installments(array(select id from public.advance_installments where seq = 1), true), 1, 'one month confirmed');
select throws_ok($$select public.cancel_advance((select id from adv), 'Yanlış')$$, '55000', null, 'not cancelled once a deduction started');
select public.deduct_advance_installments(array(select id from public.advance_installments where deducted_on is null), true);
select is((select status from public.advances), 'closed', 'closed when nothing is left');
select public.deduct_advance_installments(array(select id from public.advance_installments where seq = 3), false);
select is((select status from public.advances), 'paid', 'undoing a confirmation reopens it');

-- An existing debt entered by hand; rounding stays in the last part.
select lives_ok($$select public.add_advance(pg_temp.emp('MD'), 1000, 3, current_date - 40, current_date, 'Devreden bakiye')$$, 'entered by hand');
select is((select string_agg(amount::text, ' ' order by seq) from public.advance_installments where employee_id = pg_temp.emp('MD')), '333.33 333.33 333.34', 'the rounding goes to the last');
select lives_ok($$select public.cancel_advance((select id from public.advances where employee_id = pg_temp.emp('MD')), 'Yanlış kişi')$$, 'a mistaken entry is cancelled');
reset role;


-- The single deduction: the installment question left empty, or not asked at all.
reset role;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select public.set_employee_salary(pg_temp.emp('MD'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);
select public.set_employee_salary(pg_temp.emp('GM'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a2');
select public.start_request(pg_temp.tid('av-test-a'), (select flow from ctx), '{"tutar": 3000}');
reset role;
select is((select installments from public.advances where employee_id = pg_temp.emp('MD') and status <> 'cancelled'), 1, 'an empty installment answer means one deduction');
update public.policy_parameters set value = '1' where tenant_id = pg_temp.tid('av-test-a') and code = 'P-17';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a1');
select public.start_request(pg_temp.tid('av-test-a'), (select flow from ctx), '{"tutar": 3000}');
reset role;
select is((select installments from public.advances where employee_id = pg_temp.emp('GM')), 1, 'a firm without installments gets one deduction');

-- The firm's choice: one installment means the question is not asked.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select ok(not (select form::text from public.request_flows(pg_temp.tid('av-test-a'))) like '%"taksit"%', 'no installment question when the firm allows one');
reset role;

select * from finish();
rollback;
