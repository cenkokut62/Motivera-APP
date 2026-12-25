-- Overdue approvals to a role, repeated reminders, waiting for an event, archiving a flow.
-- Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000036a0', 'fg-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a1', 'fg-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a2', 'fg-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000036a3', 'fg-staff@example.invalid');
select create_tenant_with_owner('Orta Gıda', 'fg-test-a', '00000000-0000-4000-a000-0000000036a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'fg-test-a' and u.email in ('fg-gm@example.invalid', 'fg-mgr@example.invalid', 'fg-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('fg-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('fg-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('fg-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000036a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('fg-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000036a2', (select id from public.departments where tenant_id = pg_temp.tid('fg-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000036a1'),
  ('50000000-0000-4000-a000-0000000036a3', (select id from public.departments where tenant_id = pg_temp.tid('fg-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000036a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000036a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a1'),
  ('50000000-0000-4000-a000-0000000036a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a2'),
  ('50000000-0000-4000-a000-0000000036a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000036a3');

-- A flow with one approval node; p_extra is merged into the node (sla, on_timeout).
create function pg_temp.mk(n int, p_extra jsonb) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000360' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('fg-test-a'), 'Süreli ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('fg-test-a'), v_flow, jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
    'onay', jsonb_build_object('type', 'approval', 'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager')),
      'approved', 'ok', 'rejected', 'ret') || p_extra,
    'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
    'published', 1, now());
end $f$;

insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000036a1', pg_temp.tid('fg-test-a'), 'İK yedek');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid('fg-test-a'), '00000000-0000-4000-a000-0000000036a1', '60000000-0000-4000-a000-0000000036a1');

select throws_ok($$select private.flow_validate('{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "sla": {"hours": 1}, "on_timeout": "role", "approved": "e", "rejected": "e"}, "e": {"type": "end", "outcome": "approved"}}}')$$,
  '22023', null, 'a role must be chosen');
select throws_ok($$select private.flow_validate('{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "sla": {"hours": 1}, "repeat_hours": 4, "approved": "e", "rejected": "e"}, "e": {"type": "end", "outcome": "approved"}}}')$$,
  '22023', null, 'repeating needs the reminder');
select throws_ok($$select private.flow_validate('{"start": "w", "nodes": {"w": {"type": "wait", "event": "moon", "next": "e"}, "e": {"type": "end", "outcome": "completed"}}}')$$,
  '22023', null, 'an unknown event is refused');

select pg_temp.mk(1, '{"sla": {"hours": 4}, "on_timeout": "role", "timeout_role": "60000000-0000-4000-a000-0000000036a1"}');
select pg_temp.mk(2, '{"sla": {"hours": 4}, "on_timeout": "remind", "repeat_hours": 8}');
create function pg_temp.start(n int) returns uuid language sql as $$
  select private.flow_start(('30000000-0000-4000-a000-00000000360' || n)::uuid, pg_temp.emp('ST'), null, '{}')
$$;
create temp table runs as select 1 as n, pg_temp.start(1) as id union all select 2, pg_temp.start(2);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id in (select id from runs);
select private.flow_approval_tick();
select is((select status from public.flow_approvals where run_id = (select id from runs where n = 1) and approver_employee_id = pg_temp.emp('MD')),
  'escalated', 'the late approver is relieved');
select is((select count(*)::int from public.flow_approvals where run_id = (select id from runs where n = 1)
  and approver_employee_id = pg_temp.emp('GM') and status = 'pending' and due_at is null), 1, 'the role holder is asked');
select ok((select reminders = 1 and due_at > now() from public.flow_approvals where run_id = (select id from runs where n = 2)),
  'reminded once, and due again');
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = (select id from runs where n = 2);
select private.flow_approval_tick();
select is((select count(*)::int from private.outbox where run_id = (select id from runs where n = 2) and template = 'approval_reminder'),
  2, 'and reminded again');

-- waiting until the person returns what they hold
insert into public.flows (id, tenant_id, name) values ('30000000-0000-4000-a000-000000003603', pg_temp.tid('fg-test-a'), 'İade bekle');
insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
values (pg_temp.tid('fg-test-a'), '30000000-0000-4000-a000-000000003603',
  '{"start": "w", "nodes": {"w": {"type": "wait", "event": "assets_returned", "next": "e"}, "e": {"type": "end", "outcome": "completed"}}}', 'published', 1, now());
insert into public.assets (id, tenant_id, tag, name) values ('40000000-0000-4000-a000-000000003601', pg_temp.tid('fg-test-a'), 'D-1', 'Dizüstü');
insert into public.asset_assignments (tenant_id, asset_id, employee_id)
values (pg_temp.tid('fg-test-a'), '40000000-0000-4000-a000-000000003601', pg_temp.emp('ST'));
insert into runs select 3, pg_temp.start(3);
do $$ begin
  for i in 1..7 loop
    perform private.flow_tick();
    update private.flow_jobs set due_at = now() where done_at is null and run_id = (select id from runs where n = 3);
  end loop;
end $$;
select is((select status from public.flow_runs where id = (select id from runs where n = 3)), 'waiting', 'still holding it after many looks');
update public.asset_assignments set returned_at = now() where asset_id = '40000000-0000-4000-a000-000000003601';
update private.flow_jobs set due_at = now() where run_id = (select id from runs where n = 3) and done_at is null;
select private.flow_tick();
select is((select status from public.flow_runs where id = (select id from runs where n = 3)), 'completed', 'returned, so it goes on');

-- a several-answers value read from the card
insert into public.custom_fields (id, tenant_id, label, kind, options, personal, position)
values ('60000000-0000-4000-a000-0000000036b1', pg_temp.tid('fg-test-a'), 'Belgeler', 'multi', array['A', 'B'], false, 1);
update public.employees set custom = '{"60000000-0000-4000-a000-0000000036b1": ["A", "B"]}' where id = pg_temp.emp('ST');
insert into public.flows (id, tenant_id, name) values ('30000000-0000-4000-a000-000000003604', pg_temp.tid('fg-test-a'), 'Belge sorusu');
insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
values (pg_temp.tid('fg-test-a'), '30000000-0000-4000-a000-000000003604',
  '{"start": "r", "nodes": {"r": {"type": "read", "source": "custom", "fields": {"b": "60000000-0000-4000-a000-0000000036b1"}, "next": "c"}, "c": {"type": "condition", "branches": [{"when": {"op": "in", "args": ["B", {"var": "vars.b"}]}, "next": "y"}], "else": "n"}, "y": {"type": "end", "outcome": "approved"}, "n": {"type": "end", "outcome": "rejected"}}}', 'published', 1, now());
select lives_ok($$select private.flow_validate((select definition from public.flow_versions where flow_id = '30000000-0000-4000-a000-000000003604'))$$, 'publishable');
insert into runs select 4, pg_temp.start(4);
select is((select outcome from public.flow_runs where id = (select id from runs where n = 4)), 'approved', 'the list holds the value');

-- archive; run 1 is still waiting for the role holder
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000036a3');
select throws_ok($$select public.archive_flow('30000000-0000-4000-a000-000000003601')$$, '42501', null, 'staff cannot archive');
select pg_temp.as_user('00000000-0000-4000-a000-0000000036a0');
select throws_ok($$delete from public.flows where id = '30000000-0000-4000-a000-000000003603'$$, '23503', null, 'a flow that ran cannot be deleted');
select lives_ok($$select public.archive_flow('30000000-0000-4000-a000-000000003603')$$, 'the owner archives a flow that ran');
select lives_ok($$select public.archive_flow('30000000-0000-4000-a000-000000003601')$$, 'and one with a request in progress');
select is((select count(*)::int from public.approval_photos(pg_temp.tid('fg-test-a'))), 0, 'no photo rows for another user');
reset role;
select ok((select archived_at is not null and name like 'İade bekle (arşiv %' from public.flows where id = '30000000-0000-4000-a000-000000003603'), 'marked and renamed');
select is((select count(*)::int from public.flow_versions where flow_id = '30000000-0000-4000-a000-000000003603' and status = 'published'), 0, 'nothing left to start');

select lives_ok($$select private.flow_apply_decision((select id from public.flow_approvals where run_id = (select id from runs where n = 1) and status = 'pending'), true, null, false)$$,
  'the request in progress is still decided');
select is((select status from public.flow_runs where id = (select id from runs where n = 1)), 'completed', 'and completes');

select * from finish();
rollback;
