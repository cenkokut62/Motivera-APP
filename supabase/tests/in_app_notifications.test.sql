-- In-app notifications (doc §12): written by the engine, read only by their owner, retention.
-- Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000020a0', 'nt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000020a1', 'nt-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000020a2', 'nt-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000020a3', 'nt-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000020b0', 'nt-owner-b@example.invalid');
select create_tenant_with_owner('Uç Gıda', 'nt-test-a', '00000000-0000-4000-a000-0000000020a0');
select create_tenant_with_owner('Dış Gıda', 'nt-test-b', '00000000-0000-4000-a000-0000000020b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'nt-test-a' and u.email in ('nt-gm@example.invalid', 'nt-mgr@example.invalid', 'nt-staff@example.invalid');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('nt-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('nt-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('nt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000020a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('nt-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000020a2', (select id from public.departments where tenant_id = pg_temp.tid('nt-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000020a1'),
  ('50000000-0000-4000-a000-0000000020a3', (select id from public.departments where tenant_id = pg_temp.tid('nt-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000020a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000020a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000020a1'),
  ('50000000-0000-4000-a000-0000000020a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000020a2'),
  ('50000000-0000-4000-a000-0000000020a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000020a3');

-- A flow with one approval node; p_extra is merged into the node (sla, on_timeout).
create function pg_temp.mk(n int, p_extra jsonb) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000200' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('nt-test-a'), 'Süreli ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('nt-test-a'), v_flow, jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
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


select set_config('nt.r1', private.flow_start('30000000-0000-4000-a000-000000002001', pg_temp.emp('ST'), null, '{}')::text, true);

-- 1-2: the approver is notified with the flow and requester names
select is((select count(*) from public.notifications where kind = 'approval_requested' and employee_id = pg_temp.emp('MD')), 1::bigint,
  'the approver gets an approval_requested notification');
select is((select data from public.notifications where kind = 'approval_requested' and employee_id = pg_temp.emp('MD')),
  '{"flow_name": "Süreli 1", "subject_name": "Burak Yıldız"}'::jsonb, 'it carries the flow and requester names');

-- 3-5: access
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000020a2');
select is((select count(*) from public.notifications), 1::bigint, 'the approver reads their own notification');
select throws_ok($$update public.notifications set kind = 'flow_failed'$$, '42501', null, 'only read_at can be changed');
update public.notifications set read_at = now() where read_at is null;
select is((select count(*) from public.notifications where read_at is not null), 1::bigint, 'a person marks their notification read');
select pg_temp.as_user('00000000-0000-4000-a000-0000000020a3');
select is((select count(*) from public.notifications), 0::bigint, 'the requester does not see the approver''s notification');
select pg_temp.as_user('00000000-0000-4000-a000-0000000020b0');
select is((select count(*) from public.notifications), 0::bigint, 'another firm sees nothing');
reset role;

-- 9: the requester hears the decision
select set_config('nt.a1', (select id::text from public.flow_approvals where run_id = current_setting('nt.r1')::uuid and status = 'pending'), true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000020a2');
select public.decide_approval(current_setting('nt.a1')::uuid, true);
reset role;
select is((select data ->> 'decision' from public.notifications where kind = 'approval_decided' and employee_id = pg_temp.emp('ST')),
  'approved', 'the requester is told the decision');

-- 10-12: reminder and escalation
select set_config('nt.r2', private.flow_start('30000000-0000-4000-a000-000000002004', pg_temp.emp('ST'), null, '{}')::text, true);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('nt.r2')::uuid;
select private.flow_approval_tick();
select is((select count(*) from public.notifications where kind = 'approval_reminder' and run_id = current_setting('nt.r2')::uuid), 1::bigint,
  'a reminder notification is written');
select set_config('nt.r3', private.flow_start('30000000-0000-4000-a000-000000002001', pg_temp.emp('ST'), null, '{}')::text, true);
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('nt.r3')::uuid;
select private.flow_approval_tick();
select is((select string_agg(kind || ':' || e.employee_no, ',' order by e.employee_no, n.kind) from public.notifications n
  join public.employees e on e.id = n.employee_id
  where n.run_id = current_setting('nt.r3')::uuid and n.kind in ('approval_escalated', 'approval_requested')),
  'approval_requested:GM,approval_escalated:MD,approval_requested:MD', 'escalation tells the late approver and the next one');
-- 12: a failed run tells the firm owner (signup gives the owner a card)
select private.create_owner_card(pg_temp.tid('nt-test-a'), '00000000-0000-4000-a000-0000000020a0', '+905550000099', 'Sahibi');
update public.flow_approvals set due_at = now() - interval '1 minute' where run_id = current_setting('nt.r3')::uuid and status = 'pending';
select private.flow_approval_tick();
select is((select count(*) from public.notifications n join public.employees e on e.id = n.employee_id
  where n.kind = 'flow_failed' and n.run_id = current_setting('nt.r3')::uuid and e.user_id = '00000000-0000-4000-a000-0000000020a0'),
  1::bigint, 'the owner hears about a failed run');

-- 13-14: retention
update public.notifications set created_at = now() - interval '91 days' where kind = 'approval_decided';
update public.notifications set read_at = now() - interval '31 days' where kind = 'approval_reminder';
select is(private.notifications_cleanup(), 2, 'old and long-read notifications are deleted');
select is((select count(*) from public.notifications where kind in ('approval_decided', 'approval_reminder')), 0::bigint, 'and they are gone');

select * from finish();
rollback;
