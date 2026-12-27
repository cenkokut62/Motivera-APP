-- Payroll-ready advances: pay period and source, partial deduction, postponing, closing in one go. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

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

select public.add_advance(pg_temp.emp('ST'), 1000, 2, current_date, date '2027-03-01', null);
select public.add_advance(pg_temp.emp('GM'), 100, 1, current_date, date '2027-03-01', null);
reset role;
create temp table ids as select
  (select id from public.advances where employee_id = pg_temp.emp('ST')) as adv,
  (select id from public.advance_installments where employee_id = pg_temp.emp('ST') and seq = 1) as one,
  (select id from public.advance_installments where employee_id = pg_temp.emp('ST') and seq = 2) as two,
  (select id from public.advance_installments where employee_id = pg_temp.emp('GM')) as gm;
grant select on ids to public;
create function pg_temp.total() returns text language sql as $$
  select sum(amount)::text from public.advance_installments where advance_id = (select adv from ids)
$$;
grant execute on function pg_temp.total() to public;

-- Postponing.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026b0');
select throws_ok($$select public.postpone_advance_installment((select two from ids), '2027-06-01', 'x')$$, '42501', null, 'another firm cannot postpone');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select throws_ok($$select public.postpone_advance_installment((select two from ids), '2027-06-01', 'x')$$, '42501', null, 'nor the person themselves');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select throws_ok($$select public.postpone_advance_installment((select two from ids), '2027-04-01', 'x')$$, '22023', null, 'only to a later month');
select throws_ok($$select public.postpone_advance_installment((select two from ids), '2027-06-01', ' ')$$, '22023', null, 'a reason is needed');
select lives_ok($$select public.postpone_advance_installment((select two from ids), '2027-06-01', 'Ücretsiz izinde')$$, 'postponed');
select lives_ok($$select public.postpone_advance_installment((select two from ids), '2027-07-01', 'Yine')$$, 'and again');
select is((select month::text || ' ' || original_month::text || ' ' || pg_temp.total() from public.advance_installments where id = (select two from ids)),
  '2027-07-01 2027-04-01 1000.00', 'the first month is kept, the total too');

-- The screen deducts with the row's month as the period.
select is(public.deduct_advance_installments(array[(select one from ids)], true), 1, 'deducted by hand');
select is(public.deduct_advance_installments(array[(select one from ids)], true), 0, 'a second call takes nothing');
select is((select deducted_period::text || ' ' || deducted_source from public.advance_installments where id = (select one from ids)), '2027-03-01 manual', 'period and source kept');
select throws_ok($$select public.postpone_advance_installment((select one from ids), '2027-09-01', 'x')$$, '55000', null, 'a deducted one cannot move');
select throws_ok($$select private.deduct_installment((select two from ids), 1, '2027-07-01', 'payroll')$$, '42501', null, 'the deduction function is not open to users');
reset role;

-- What payroll will do: take part of it, the rest moves on.
select ok(private.deduct_installment((select two from ids), 200, '2027-07-01', 'payroll'), 'part taken');
select ok(not private.deduct_installment((select two from ids), 200, '2027-07-01', 'payroll'), 'not twice');
select is((select string_agg(seq || ':' || amount || ':' || month, ' ' order by seq) || ' ' || pg_temp.total()
    from public.advance_installments where advance_id = (select adv from ids) and seq > 1),
  '2:200.00:2027-07-01 3:300.00:2027-08-01 1000.00', 'the rest is a new installment and the total holds');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select throws_ok($$select public.deduct_advance_installments(array[(select two from ids)], false)$$, '55000', null, 'what payroll took is not undone here');
select public.deduct_advance_installments(array(select id from public.advance_installments where advance_id = (select adv from ids) and deducted_on is null), true);
select is((select status from public.advances where id = (select adv from ids)), 'closed', 'closed once the remainder is taken');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a1');
select throws_ok($$select public.postpone_advance_installment((select gm from ids), '2027-06-01', 'x')$$, '42501', null, 'not their own, whatever the role');
select throws_ok($$select public.settle_advance_many((select adv from ids), '{}', null, null)$$, '22023', null, 'nothing to settle with');
reset role;

-- A travel advance closed in one go.
insert into public.advances (id, tenant_id, employee_id, amount, installments, status, payable_from, kind, return_on, paid_on)
values ('80000000-0000-4000-a000-0000000026a9', pg_temp.tid('av-test-a'), pg_temp.emp('MD'), 1000, 1, 'paid', current_date,
  'travel', current_date, current_date);
insert into public.flows (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000026a9', pg_temp.tid('av-test-a'), 'Masraf denemesi');
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('61000000-0000-4000-a000-0000000026a9', pg_temp.tid('av-test-a'), '60000000-0000-4000-a000-0000000026a9',
   '{"form": {"fields": [{"key": "masraflar", "label": "Masraflar", "type": "expense_lines"}]}, "nodes": {}}');
insert into public.flow_runs (id, tenant_id, flow_version_id, subject_employee_id, status, outcome, context)
select id::uuid, pg_temp.tid('av-test-a'), '61000000-0000-4000-a000-0000000026a9', pg_temp.emp(who), 'completed', 'approved',
  jsonb_build_object('input', jsonb_build_object('masraflar', jsonb_build_object('total', total)))
from (values ('62000000-0000-4000-a000-0000000026a1', 'MD', 300), ('62000000-0000-4000-a000-0000000026a2', 'MD', 400),
  ('62000000-0000-4000-a000-0000000026a3', 'ST', 50)) x(id, who, total);
create function pg_temp.many(p_runs text, p_cash numeric) returns void language sql as $$
  select public.settle_advance_many('80000000-0000-4000-a000-0000000026a9',
    (select coalesce(array_agg(('62000000-0000-4000-a000-0000000026' || x)::uuid), '{}') from unnest(string_to_array(p_runs, ',')) x),
    p_cash, null)
$$;
grant execute on function pg_temp.many(text, numeric) to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026b0');
select throws_ok($$select pg_temp.many('a1', null)$$, '42501', null, 'another firm cannot close it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select throws_ok($$select pg_temp.many('a1,a3', null)$$, '22023', null, 'one bad request refuses the lot');
select is((select count(*)::int from public.advance_settlements where advance_id = '80000000-0000-4000-a000-0000000026a9'), 0, 'and nothing is left behind');
select lives_ok($$select pg_temp.many('a1,a2', 300)$$, 'two requests and cash');
select is((select status from public.advances where id = '80000000-0000-4000-a000-0000000026a9'), 'closed', 'closed when covered');
select throws_ok($$select pg_temp.many('a1', null)$$, '55000', null, 'a closed one is not reported as done');
reset role;

select * from finish();
rollback;
