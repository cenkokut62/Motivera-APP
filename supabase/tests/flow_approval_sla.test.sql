-- Approval deadlines (F2.4b): business-hour arithmetic, escalation, automatic decision, reminder.
-- Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000019a0', 'sl-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000019a1', 'sl-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000019a2', 'sl-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000019a3', 'sl-staff@example.invalid');
select create_tenant_with_owner('Orta Gıda', 'sl-test-a', '00000000-0000-4000-a000-0000000019a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'sl-test-a' and u.email in ('sl-gm@example.invalid', 'sl-mgr@example.invalid', 'sl-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('sl-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('sl-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('sl-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000019a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('sl-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000019a2', (select id from public.departments where tenant_id = pg_temp.tid('sl-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000019a1'),
  ('50000000-0000-4000-a000-0000000019a3', (select id from public.departments where tenant_id = pg_temp.tid('sl-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000019a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000019a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000019a1'),
  ('50000000-0000-4000-a000-0000000019a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000019a2'),
  ('50000000-0000-4000-a000-0000000019a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000019a3');

-- A flow with one approval node; p_extra is merged into the node (sla, on_timeout).
create function pg_temp.mk(n int, p_extra jsonb) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000190' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('sl-test-a'), 'Süreli ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('sl-test-a'), v_flow, jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
    'onay', jsonb_build_object('type', 'approval', 'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager')),
      'approved', 'ok', 'rejected', 'ret') || p_extra,
    'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
    'published', 1, now());
end $f$;
select pg_temp.mk(1, '{"sla": {"hours": 4}}');
select pg_temp.mk(2, '{"sla": {"hours": 4}, "on_timeout": "approve"}');
select pg_temp.mk(3, '{"sla": {"hours": 4}, "on_timeout": "reject"}');
select pg_temp.mk(4, '{"sla": {"hours": 4}, "on_timeout": "remind"}');
select pg_temp.mk(5, '{"sla": {"hours": 4, "mode": "calendar"}}');
select pg_temp.mk(6, '{}');

-- 1-3: business-hour arithmetic (built-in Monday-Friday 09:00-18:00 without a calendar)
select is(private.work_due(pg_temp.tid('sl-test-a'), pg_temp.emp('MD'), '2027-01-08 17:00+03', 7200),
  '2027-01-11 10:00+03'::timestamptz, 'Friday 17:00 + 2 hours lands on Monday 10:00');
select is(private.work_due(pg_temp.tid('sl-test-a'), pg_temp.emp('MD'), '2026-12-31 17:00+03', 7200),
  '2027-01-04 10:00+03'::timestamptz, 'a public holiday (1 January) is skipped');
-- a calendar with a lunch break and a closed day
insert into public.work_calendars (id, tenant_id, name, is_default, week) values
  ('70000000-0000-4000-a000-0000000019a1', pg_temp.tid('sl-test-a'), 'Merkez', true,
   '{"1": [["09:00","12:00"],["13:00","18:00"]], "2": [["09:00","12:00"],["13:00","18:00"]], "3": [["09:00","18:00"]]}');
insert into public.calendar_exceptions (tenant_id, calendar_id, day, name, hours)
values (pg_temp.tid('sl-test-a'), '70000000-0000-4000-a000-0000000019a1', '2027-02-02', 'Şirket günü', null);
select is(private.work_due(pg_temp.tid('sl-test-a'), pg_temp.emp('MD'), '2027-02-01 11:30+03', 3600),
  '2027-02-01 13:30+03'::timestamptz, 'the lunch break is not counted');
select is(private.work_due(pg_temp.tid('sl-test-a'), pg_temp.emp('MD'), '2027-02-01 17:30+03', 3600),
  '2027-02-03 09:30+03'::timestamptz, 'a closed exception day is skipped');
delete from public.work_calendars where id = '70000000-0000-4000-a000-0000000019a1';

-- 5-6: validation
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[{"kind":"manager"}],"approved":"a","rejected":"a","on_timeout":"remind"}}}')$$,
  '22023', null, 'on_timeout needs an sla');
select throws_ok($$select private.flow_validate('{"start":"a","nodes":{"a":{"type":"approval","approvers":[{"kind":"manager"}],"approved":"a","rejected":"a","sla":{"hours":0}}}}')$$,
  '22023', null, 'the sla must be at least one hour');

-- 7-8: deadlines are set only when the node has an sla
select set_config('sl.r1', private.flow_start('30000000-0000-4000-a000-000000001901', pg_temp.emp('ST'), null, '{}')::text, true);
select set_config('sl.r6', private.flow_start('30000000-0000-4000-a000-000000001906', pg_temp.emp('ST'), null, '{}')::text, true);
select ok((select due_at is not null from public.flow_approvals where run_id = current_setting('sl.r1')::uuid), 'an sla node sets a deadline');
select ok((select due_at is null from public.flow_approvals where run_id = current_setting('sl.r6')::uuid), 'no sla, no deadline');
-- 9: calendar mode counts plain hours
select set_config('sl.r5', private.flow_start('30000000-0000-4000-a000-000000001905', pg_temp.emp('ST'), null, '{}')::text, true);
select ok((select due_at between now() + interval '3 hours 59 minutes' and now() + interval '4 hours 1 minute'
  from public.flow_approvals where run_id = current_setting('sl.r5')::uuid), 'calendar mode is plain clock hours');

-- 10: nothing happens before the deadline
select private.flow_approval_tick();
select is((select status from public.flow_approvals where run_id = current_setting('sl.r1')::uuid), 'pending', 'before the deadline nothing changes');

-- 11-13: escalation, then failure when nobody is above
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('sl.r1')::uuid;
select private.flow_approval_tick();
select is((select string_agg(a.status || ':' || e.employee_no, ',' order by a.level)
  from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
  where a.run_id = current_setting('sl.r1')::uuid), 'escalated:MD,pending:GM', 'a late approval moves up to the next person');
select is((select level from public.flow_approvals where run_id = current_setting('sl.r1')::uuid and status = 'pending'), 1, 'the new approval is one level up');
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('sl.r1')::uuid and status = 'pending';
select private.flow_approval_tick();
select is((select status from public.flow_runs where id = current_setting('sl.r1')::uuid), 'failed', 'with nobody above the run fails');

-- 14: automatic approval
select set_config('sl.r2', private.flow_start('30000000-0000-4000-a000-000000001902', pg_temp.emp('ST'), null, '{}')::text, true);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('sl.r2')::uuid;
select private.flow_approval_tick();
select is((select outcome || ':' || (select output ->> 'auto' from public.flow_run_steps s where s.run_id = r.id and s.node_type = 'approval_decision')
  from public.flow_runs r where r.id = current_setting('sl.r2')::uuid), 'approved:true', 'on_timeout approve decides for the system and says so');
-- 15: automatic rejection
select set_config('sl.r3', private.flow_start('30000000-0000-4000-a000-000000001903', pg_temp.emp('ST'), null, '{}')::text, true);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('sl.r3')::uuid;
select private.flow_approval_tick();
select is((select outcome from public.flow_runs where id = current_setting('sl.r3')::uuid), 'rejected', 'on_timeout reject rejects');
-- 16: reminder only
select set_config('sl.r4', private.flow_start('30000000-0000-4000-a000-000000001904', pg_temp.emp('ST'), null, '{}')::text, true);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('sl.r4')::uuid;
select private.flow_approval_tick();
select is((select count(*) from private.outbox where run_id = current_setting('sl.r4')::uuid and template = 'approval_reminder'), 1::bigint, 'on_timeout remind sends one reminder');
-- 17: the reminded approval stays open
select is((select status from public.flow_approvals where run_id = current_setting('sl.r4')::uuid), 'pending', 'and the approval stays pending');

select * from finish();
rollback;
