-- Task, information request, card change and called flows (doc §8.1). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000081a0', 'st-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000081a2', 'st-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000081a3', 'st-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000081b0', 'st-other@example.invalid');
select create_tenant_with_owner('Adım Gıda', 'st-test-a', '00000000-0000-4000-a000-0000000081a0');
select create_tenant_with_owner('Adım Yapı', 'st-test-b', '00000000-0000-4000-a000-0000000081b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'st-test-a' and u.email in ('st-mgr@example.invalid', 'st-staff@example.invalid');

create function pg_temp.tid() returns uuid language sql as $$
  select id from public.tenants where slug = 'st-test-a'
$$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.tid(), pg_temp.emp(text), pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000081a1', d.id, 'Satış Müdürü' from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id) select
  '50000000-0000-4000-a000-0000000081a2', d.id, 'Satış Uzmanı', '50000000-0000-4000-a000-0000000081a1'
  from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000081a1', 'MD', 'Selin', 'Koç', current_date - 900, 'indefinite', '00000000-0000-4000-a000-0000000081a2');


-- Publishes a flow whose definition is given, started by hand unless said otherwise.
create function pg_temp.mkflow(n int, p_nodes jsonb, p_trigger jsonb default '{"kind": "manual"}') returns uuid
language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000810' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid(), 'Adım ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid(), v_flow, jsonb_build_object('start', 'a', 'trigger', p_trigger, 'nodes', p_nodes),
    'published', 1, now());
  return v_flow;
end $f$;
create function pg_temp.run(n int) returns public.flow_runs language sql security definer as $$
  select r.* from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
  where v.flow_id = ('30000000-0000-4000-a000-00000000810' || n)::uuid order by r.started_at desc limit 1
$$;
create function pg_temp.task(n int) returns uuid language sql security definer as $$
  select id from public.flow_tasks where run_id = (pg_temp.run(n)).id and status = 'pending' limit 1
$$;
create function pg_temp.start(n int, no text) returns uuid language sql as $$
  select private.flow_start(('30000000-0000-4000-a000-00000000810' || n)::uuid, pg_temp.emp(no), null, '{}')
$$;
grant execute on function pg_temp.run(int), pg_temp.task(int) to public;

insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000081a2', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite',
   '00000000-0000-4000-a000-0000000081a3');

-- Ask the subject, then change their card from the answer.
select pg_temp.mkflow(1, '{
  "a": {"type": "ask", "assignee": [{"kind": "subject"}], "title": "Sözleşme bitişi", "sla": {"hours": 24, "mode": "calendar"},
        "fields": [{"key": "bitis", "label": "Bitiş tarihi", "type": "date", "required": true}], "next": "u"},
  "u": {"type": "update", "set": {"contract_end_date": {"var": "vars.bitis"}, "title": "Uzman"}, "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(1, 'ST');
select is((pg_temp.run(1)).status, 'waiting', 'the run waits for the answer');
select is((select count(*) from public.notifications where employee_id = pg_temp.emp('ST') and kind = 'task_assigned'
  and run_id is null and data ? 'task_id'), 1::bigint, 'the subject of a hidden run still hears about their task');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081b0');
select throws_ok(format('select public.complete_task(%L, %L)', pg_temp.task(1), '{"bitis": "2027-05-01"}'),
  '42501', null, 'another firm cannot answer');
select is((select count(*) from public.flow_tasks where tenant_id = pg_temp.tid()), 0::bigint, 'nor read it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a2');
select throws_ok(format('select public.complete_task(%L, %L)', pg_temp.task(1), '{"bitis": "2027-05-01"}'),
  '42501', null, 'only the person asked answers');
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a3');
select is((select count(*) from public.my_tasks(pg_temp.tid())), 1::bigint, 'it is in their list');
select throws_ok(format('select public.complete_task(%L, %L)', pg_temp.task(1), '{}'), '22023', null, 'a required question');
select throws_ok(format('select public.complete_task(%L, %L)', pg_temp.task(1), '{"bitis": "yarın"}'), '22023', null, 'a real date');
create temp table t1 as select pg_temp.task(1) as id; grant select on t1 to public;
select lives_ok($$select public.complete_task((select id from t1), '{"bitis": "2027-05-01", "extra": 1}')$$, 'answered');
select throws_ok($$select public.complete_task((select id from t1), '{"bitis": "2027-05-01"}')$$, '22023', null, 'once');
reset role;
select set_config('request.jwt.claims', '', true);
select private.flow_tick();
select is((select contract_end_date::text || ' ' || title from public.employees where id = pg_temp.emp('ST')),
  '2027-05-01 Uzman', 'the card has the answer');
select is((pg_temp.run(1)).status, 'completed', 'and the run is done');
select is((select actor_user_id from public.audit_log where table_name = 'employees' and record_id = pg_temp.emp('ST')::text
  and action = 'update' order by id desc limit 1), null::uuid, 'no person is blamed for the change');
select ok(not (pg_temp.run(1)).context -> 'vars' ? 'extra', 'nothing extra is kept');

-- Time limit: a reminder, then the person above, then failure.
select pg_temp.mkflow(2, '{"a": {"type": "task", "assignee": [{"kind": "subject"}], "title": "Kartı teslim al",
  "sla": {"hours": 2, "mode": "calendar"}, "next": "e"}, "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(2, 'ST');
update public.flow_tasks set remind_at = now() - interval '1 minute' where id = pg_temp.task(2);
select private.flow_task_tick();
select is((select count(*) from public.notifications where employee_id = pg_temp.emp('ST') and kind = 'task_reminder'), 1::bigint, 'reminded once');
update public.flow_tasks set due_at = now() - interval '1 minute' where id = pg_temp.task(2);
select private.flow_task_tick();
select is((select assignee_employee_id from public.flow_tasks where id = pg_temp.task(2)), pg_temp.emp('MD'), 'then the manager');
update public.flow_tasks set due_at = now() - interval '1 minute' where id = pg_temp.task(2);
select private.flow_task_tick();
select is((pg_temp.run(2)).status, 'failed', 'and with nobody above, the run fails');
select is((select count(*) from public.flow_tasks where run_id = (pg_temp.run(2)).id and status = 'pending'), 0::bigint, 'nothing stays open');

-- A called flow: the parent waits, resumes with the outcome, and fails with the child.
select pg_temp.mkflow(3, '{"a": {"type": "task", "assignee": [{"kind": "manager"}], "title": "Onay ver",
  "sla": {"hours": 2, "mode": "calendar"}, "next": "e"}, "e": {"type": "end", "outcome": "approved"}}');
select pg_temp.mkflow(4, '{"a": {"type": "subflow", "flow_id": "30000000-0000-4000-a000-000000008103", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(4, 'ST');
select is((pg_temp.run(3)).trigger || (pg_temp.run(3)).status, 'subwaiting', 'the child runs');
select is((pg_temp.run(4)).status, 'waiting', 'the parent waits');
select private.flow_tick();
select is((pg_temp.run(4)).status, 'waiting', 'still, until the child ends');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a2');
select public.complete_task(pg_temp.task(3));
reset role;
select set_config('request.jwt.claims', '', true);
select private.flow_tick();
select is((pg_temp.run(4)).status || ' ' || ((pg_temp.run(4)).context #>> '{vars,sub_outcome}'), 'completed approved', 'resumed with the outcome');
-- One transaction has one now(): age the older runs so "latest" means latest.
update public.flow_runs set started_at = started_at - interval '1 hour' where tenant_id = pg_temp.tid();
select pg_temp.start(4, 'ST');
select private.flow_fail((pg_temp.run(3)).id, 'deneme');
select private.flow_tick();
select is((pg_temp.run(4)).status, 'failed', 'a failed child fails the parent');

-- One transaction has one now(): age the older runs so "latest" means latest.
update public.flow_runs set started_at = started_at - interval '1 hour' where tenant_id = pg_temp.tid();
-- A leaving assignee hands the task over.
select pg_temp.start(3, 'ST');
select private.flow_hand_over(pg_temp.emp('MD'));
select is((pg_temp.run(3)).status, 'failed', 'nobody left to take it over');

-- An empty optional answer never erases a date; a card change runs in the job, under no person's name.
select pg_temp.mkflow(5, '{"a": {"type": "ask", "assignee": [{"kind": "subject"}], "title": "Yeni tarih", "sla": {"hours": 2, "mode": "calendar"},
  "fields": [{"key": "d", "label": "Tarih", "type": "date"}], "next": "u"},
  "u": {"type": "update", "set": {"contract_end_date": {"var": "vars.d"}}, "next": "e"}, "e": {"type": "end", "outcome": "completed"}}');
update public.employees set status = 'leaving' where id = pg_temp.emp('ST');
select pg_temp.start(5, 'ST');
select is((select assignee_employee_id from public.flow_tasks where id = pg_temp.task(5)), pg_temp.emp('ST'),
  'someone who is leaving still gets their own task');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a3');
select ok((select bool_and(flow_name is null and run_id is null) from public.my_tasks(pg_temp.tid())),
  'their list does not name the hidden flow');
select public.complete_task(pg_temp.task(5));
reset role;
select set_config('request.jwt.claims', '', true);
select private.flow_tick();
select is((select contract_end_date::text from public.employees where id = pg_temp.emp('ST')), '2027-05-01', 'the date stays');

-- A broken reminder keeps the deadline.
update public.flow_runs set started_at = started_at - interval '1 hour' where tenant_id = pg_temp.tid();
select pg_temp.start(2, 'ST');
update public.flow_tasks set remind_at = now() - interval '1 minute', title = 'x' where id = pg_temp.task(2);
create function pg_temp.boom() returns trigger language plpgsql as $f$ begin raise exception 'boom'; end $f$;
create trigger boom before insert on public.notifications for each row when (new.kind = 'task_reminder')
  execute function pg_temp.boom();
select private.flow_task_tick();
drop trigger boom on public.notifications;
select ok((select due_at > now() + interval '1 hour' and remind_at is not null from public.flow_tasks where id = pg_temp.task(2)),
  'the deadline stays');

-- A child that ends at once still wakes its parent.
select pg_temp.mkflow(6, '{"a": {"type": "end", "outcome": "rejected"}}');
select pg_temp.mkflow(7, '{"a": {"type": "subflow", "flow_id": "30000000-0000-4000-a000-000000008106", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(7, 'ST');
select private.flow_tick();
select is((pg_temp.run(7)).status || ' ' || ((pg_temp.run(7)).context #>> '{vars,sub_outcome}'), 'completed rejected', 'resumed');

-- Cancelling the parent closes the child's approval.
select pg_temp.mkflow(8, '{"a": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "e", "rejected": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.mkflow(9, '{"a": {"type": "subflow", "flow_id": "30000000-0000-4000-a000-000000008108", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(9, 'ST');
update public.flow_runs set status = 'cancelled', ended_at = now() where id = (pg_temp.run(9)).id;
select is((select status from public.flow_approvals where run_id = (pg_temp.run(8)).id), 'cancelled', 'closed with it');

-- Publishing a card change needs the right to edit cards.
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-000000008101', pg_temp.tid(), 'Akışçı');
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid(), '60000000-0000-4000-a000-000000008101', 'flows.manage');
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000081a2', '60000000-0000-4000-a000-000000008101', 'tenant');
insert into public.flow_versions (id, tenant_id, flow_id, definition, status)
values ('70000000-0000-4000-a000-000000008105', pg_temp.tid(), '30000000-0000-4000-a000-000000008105',
  (select definition from public.flow_versions where flow_id = '30000000-0000-4000-a000-000000008105'), 'draft');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a2');
select throws_ok($$select public.publish_flow_version('70000000-0000-4000-a000-000000008105')$$, '22023', null,
  'a flow editor without card rights');
reset role;
select set_config('request.jwt.claims', '', true);

-- What publishing refuses.
select throws_ok($$select private.flow_validate('{"start": "a", "nodes": {"a": {"type": "update", "set": {"status": "left"}, "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}}')$$, '22023', null, 'a flow cannot end employment');
select throws_ok($$select private.flow_validate('{"start": "a", "nodes": {"a": {"type": "update", "set": {"salary_band_id": "x"}, "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}}')$$, '22023', null, 'nor touch pay');
select throws_ok($$select private.flow_validate('{"start": "a", "nodes": {"a": {"type": "task", "assignee": [{"kind": "manager"}],
  "title": "x", "next": "e"}, "e": {"type": "end", "outcome": "completed"}}}')$$, '22023', null, 'a task needs a time limit');

-- A trial run goes through the new steps and leaves nothing.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a0');
select is((select public.test_flow('30000000-0000-4000-a000-000000008101', (select definition from public.flow_versions
  where flow_id = '30000000-0000-4000-a000-000000008101'), pg_temp.emp('ST'), '{}') ->> 'status'), 'completed', 'trial run');
reset role;

select * from finish();
rollback;
