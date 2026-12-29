-- Travel advances (doc §10): record, settlement, reminders, conversion, isolation. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000027a0', 'tv-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a1', 'tv-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a2', 'tv-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a3', 'tv-staff@example.invalid');
select create_tenant_with_owner('Deneme Lojistik', 'tv-test-a', '00000000-0000-4000-a000-0000000027a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'tv-test-a' and u.email in ('tv-gm@example.invalid', 'tv-mgr@example.invalid', 'tv-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('tv-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('tv-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('tv-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000027a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('tv-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000027a2', (select id from public.departments where tenant_id = pg_temp.tid('tv-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000027a1'),
  ('50000000-0000-4000-a000-0000000027a3', (select id from public.departments where tenant_id = pg_temp.tid('tv-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000027a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000027a1', 'GM', 'Kemal', 'Arslan', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000027a1'),
  ('50000000-0000-4000-a000-0000000027a2', 'MD', 'Selin', 'Koç', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000027a2'),
  ('50000000-0000-4000-a000-0000000027a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000027a3');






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


insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000027b0', 'tv-other@example.invalid');
select create_tenant_with_owner('Deneme Yapı', 'tv-test-b', '00000000-0000-4000-a000-0000000027b0');

-- Approves every pending approval of the run as whoever it waits for.
create function pg_temp.approve(p_flow uuid) returns void language plpgsql security definer as $$
declare a record;
begin
  for i in 1..3 loop
    for a in select ap.id, e.user_id from public.flow_approvals ap join public.flow_runs r on r.id = ap.run_id
      join public.flow_versions v on v.id = r.flow_version_id join public.employees e on e.id = ap.approver_employee_id
      where v.flow_id = p_flow and ap.status = 'pending' loop
      perform pg_temp.as_user(a.user_id::text);
      perform public.decide_approval(a.id, true);
    end loop;
  end loop;
end $$;
grant execute on function pg_temp.approve(uuid) to public;

update public.tenants set payroll_data_enabled = true where id = pg_temp.tid('tv-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a0');
insert into ctx (flow) select public.create_policy_from_template(pg_temp.tid('tv-test-a'), 'advance', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select flow from ctx)));
delete from ctx;
insert into ctx select public.create_flow_from_template(pg_temp.tid('tv-test-a'), 'travel_advance', null);
select lives_ok($$select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)))$$, 'the travel template publishes');
select public.set_employee_salary(pg_temp.emp('ST'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);

select pg_temp.as_user('00000000-0000-4000-a000-0000000027a3');
select public.start_request(pg_temp.tid('tv-test-a'), (select flow from ctx), jsonb_build_object('tutar', 8000, 'donus', (current_date - 3)::text, 'aciklama', 'Ankara fuarı'));
select pg_temp.approve((select flow from ctx));
reset role;
create temp table adv as select * from public.advances where tenant_id = pg_temp.tid('tv-test-a');
grant select on adv to public;
select is((select kind || ' ' || status || ' ' || (return_on = current_date - 3)::text || ' ' || (terms ->> 'P-22') from adv),
  'travel approved true 30', 'approval opens a travel record with the terms pinned');

-- A trip's money does not block a salary advance (P-04).
select is((select (private.flow_read(r, '{"type":"read","source":"advance","fields":{"n":"open"}}') ->> 'n')::int
  from public.flow_runs r where r.id = (select run_id from adv)), 0, 'not counted as an open salary advance');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a0');
select lives_ok($$select public.pay_advance((select id from adv), current_date - 3, null)$$, 'paid');
select is((select count(*)::int from public.advance_installments), 0, 'no deduction plan for a travel advance');
select is((select remaining from public.advance_list(pg_temp.tid('tv-test-a'))), 8000.00, 'all of it is to be accounted for');

-- Cash back, then an approved expense request (inserted directly: the expense flow has its own tests).
select throws_ok($$select public.settle_advance((select id from adv), null, 9000, null)$$, '22023', null, 'cash above what is open is refused');
select lives_ok($$select public.settle_advance((select id from adv), null, 1000, 'Nakit iade')$$, 'cash given back');
reset role;
insert into public.flows (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000027a1', pg_temp.tid('tv-test-a'), 'Masraf denemesi');
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('61000000-0000-4000-a000-0000000027a1', pg_temp.tid('tv-test-a'), '60000000-0000-4000-a000-0000000027a1',
   '{"form": {"fields": [{"key": "masraflar", "label": "Masraflar", "type": "expense_lines"}]}, "nodes": {}}');
insert into public.flow_runs (id, tenant_id, flow_version_id, subject_employee_id, status, outcome, context) values
  ('62000000-0000-4000-a000-0000000027a1', pg_temp.tid('tv-test-a'), '61000000-0000-4000-a000-0000000027a1', pg_temp.emp('ST'), 'completed', 'approved', '{"input": {"masraflar": {"total": 2500}}}'),
  ('62000000-0000-4000-a000-0000000027a2', pg_temp.tid('tv-test-a'), '61000000-0000-4000-a000-0000000027a1', pg_temp.emp('MD'), 'completed', 'approved', '{"input": {"masraflar": {"total": 100}}}');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a0');
select is((select string_agg(total::text, ',') from public.settlement_candidates((select id from adv))), '2500', 'only this person''s approved expense requests are offered');
select throws_ok($$select public.settle_advance((select id from adv), '62000000-0000-4000-a000-0000000027a2', null, null)$$, '22023', null, 'someone else''s request is refused');
select public.settle_advance((select id from adv), '62000000-0000-4000-a000-0000000027a1', null, null);
select is((select remaining from public.advance_list(pg_temp.tid('tv-test-a'))), 4500.00, 'the request is credited');
select throws_ok($$select public.settle_advance((select id from adv), '62000000-0000-4000-a000-0000000027a1', null, null)$$, '22023', null, 'a request is used once');
select throws_ok($$select public.cancel_advance((select id from adv), 'Yanlış')$$, '55000', null, 'not cancelled once accounting started');

-- Isolation.
select throws_ok($$insert into public.advance_settlements (tenant_id, advance_id, employee_id, amount, claimed) select tenant_id, id, employee_id, 1, 1 from adv$$, '42501', null, 'no direct writes');
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a3');
select is((select count(*)::int from public.advance_settlements), 2, 'the person sees their own');
select throws_ok($$select public.settle_advance((select id from adv), null, 1, null)$$, '42501', null, 'the person cannot close their own');
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a2');
select is((select count(*)::int from public.advance_settlements), 0, 'a colleague without the permission reads none');
select pg_temp.as_user('00000000-0000-4000-a000-0000000027b0');
select is((select count(*)::int from public.advance_settlements), 0, 'another firm reads none');
select throws_ok($$select public.settlement_candidates((select id from adv))$$, '42501', null, 'another firm cannot list requests');
reset role;

-- Reminders: after P-20 days, every P-21 days. Both count from the later of return and payment.
select private.run_travel_advances(current_date - 3 + 15);
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid('tv-test-a') and kind = 'advance_reminder'), 0, 'nothing on the last day to close');
select private.run_travel_advances(current_date - 3 + 16);
select private.run_travel_advances(current_date - 3 + 17);
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid('tv-test-a') and kind = 'advance_reminder'), 2, 'the person and the manager, once in three days');

-- Day P-22: what is left becomes a salary advance with a plan under P-18 (25 % of 40000).
select private.run_travel_advances(current_date - 3 + 30);
select private.run_travel_advances(current_date - 3 + 31);
select is((select kind || ' ' || status || ' ' || installments || ' ' || coalesce(flag, '-') from public.advances where id = (select id from adv)),
  'salary paid 1 -', 'converted once');
select is((select sum(amount) from public.advance_installments where advance_id = (select id from adv)), 4500.00, 'the plan is for what was left');

-- No salary on file: the policy's installment count is used and the record says so.
insert into public.advances (id, tenant_id, employee_id, amount, installments, status, paid_on, kind, return_on, terms) values
  ('63000000-0000-4000-a000-0000000027a1', pg_temp.tid('tv-test-a'), pg_temp.emp('MD'), 3000, 1, 'paid', current_date - 40, 'travel', current_date - 40, '{"P-17": 3, "P-18": 25, "P-20": 15, "P-21": 3, "P-22": 30, "P-26": false}');
select private.run_travel_advances();
select is((select kind || ' ' || installments || ' ' || flag from public.advances where id = '63000000-0000-4000-a000-0000000027a1'), 'salary 3 no_salary', 'no salary: converted and marked');


-- Waiting expense request holds the conversion; once it is decided the day after converts.
insert into public.advances (id, tenant_id, employee_id, amount, installments, status, paid_on, kind, return_on, terms) values
  ('63000000-0000-4000-a000-0000000027a2', pg_temp.tid('tv-test-a'), pg_temp.emp('ST'), 25000, 1, 'paid', current_date - 40, 'travel', current_date - 40, '{"P-06": 50, "P-17": 1, "P-18": 25, "P-20": 15, "P-21": 3, "P-22": 30, "P-26": true}');
insert into public.flow_runs (id, tenant_id, flow_version_id, subject_employee_id, status, context) values
  ('62000000-0000-4000-a000-0000000027a3', pg_temp.tid('tv-test-a'), '61000000-0000-4000-a000-0000000027a1', pg_temp.emp('ST'), 'waiting', '{"input": {"masraflar": {"total": 1}}}');
select private.run_travel_advances();
select is((select kind || ' ' || coalesce(flag, '-') from public.advances where id = '63000000-0000-4000-a000-0000000027a2'), 'travel -', 'a waiting expense request holds it back');
update public.flow_runs set status = 'completed', outcome = 'rejected' where id = '62000000-0000-4000-a000-0000000027a3';
-- 25000 under a 10000 monthly cap is three parts, above P-17 = 1; P-26 keeps it open and marks it.
select private.run_travel_advances();
select is((select kind || ' ' || flag from public.advances where id = '63000000-0000-4000-a000-0000000027a2'), 'travel over_limit', 'P-26: not converted, marked');
update public.advances set terms = terms || '{"P-26": false}' where id = '63000000-0000-4000-a000-0000000027a2';
update public.tenants set status = 'locked' where id = pg_temp.tid('tv-test-a');
select private.run_travel_advances();
select is((select kind from public.advances where id = '63000000-0000-4000-a000-0000000027a2'), 'travel', 'a locked firm is skipped');
update public.tenants set status = 'trial' where id = pg_temp.tid('tv-test-a');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('ST');
select private.run_travel_advances();
select is((select kind from public.advances where id = '63000000-0000-4000-a000-0000000027a2'), 'travel', 'a person who left is skipped');
update public.employees set status = 'active', leave_date = null, leave_reason = null where id = pg_temp.emp('ST');
select private.run_travel_advances();
select is((select kind || ' ' || installments || ' ' || flag from public.advances where id = '63000000-0000-4000-a000-0000000027a2'), 'salary 3 over_limit', 'three installments, marked over the limit');
select is((select (private.flow_read(r, '{"type":"read","source":"advance","fields":{"n":"open"}}') ->> 'n')::int > 0
  from public.flow_runs r where r.id = (select run_id from adv)), true, 'a converted advance counts as an open salary advance');

-- A request above what is open, and undoing a settlement.
insert into public.advances (id, tenant_id, employee_id, amount, installments, status, paid_on, kind, return_on, terms, created_at) values
  ('63000000-0000-4000-a000-0000000027a3', pg_temp.tid('tv-test-a'), pg_temp.emp('MD'), 60, 1, 'paid', current_date, 'travel', current_date, '{"P-20": 15, "P-22": 30}', now() - interval '1 day');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a0');
select public.settle_advance('63000000-0000-4000-a000-0000000027a3', '62000000-0000-4000-a000-0000000027a2', null, null);
select is((select s.amount::text || ' ' || s.claimed || ' ' || a.status from public.advance_settlements s join public.advances a on a.id = s.advance_id where a.id = '63000000-0000-4000-a000-0000000027a3'), '60.00 100.00 closed', 'the excess is kept as claimed');
reset role;
create temp table st as select id from public.advance_settlements where advance_id = '63000000-0000-4000-a000-0000000027a3';
grant select on st to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000027b0');
select throws_ok($$select public.remove_advance_settlement((select id from st))$$, '42501', null, 'another firm cannot undo');
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a2');
select throws_ok($$select public.remove_advance_settlement((select id from st))$$, '42501', null, 'the person cannot undo their own');
select pg_temp.as_user('00000000-0000-4000-a000-0000000027a0');
select lives_ok($$select public.remove_advance_settlement((select id from st))$$, 'undone');
select is((select status from public.advances where id = '63000000-0000-4000-a000-0000000027a3'), 'paid', 'open again');
select throws_ok($$select public.remove_advance_settlement((select id from public.advance_settlements where advance_id = (select id from adv) limit 1))$$, '55000', null, 'not after conversion');
reset role;

select * from finish();
rollback;
