-- After an account is gone (doc §13): approvals move on, HR opens a new account from the card. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000042a0', 'ag-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a1', 'ag-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a2', 'ag-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a3', 'ag-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000042a4', 'ag-deputy@example.invalid'),
  ('00000000-0000-4000-a000-0000000042b0', 'ag-owner-b@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'ag-test-a', '00000000-0000-4000-a000-0000000042a0');
select create_tenant_with_owner('Batı Gıda', 'ag-test-b', '00000000-0000-4000-a000-0000000042b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ag-test-a' and u.email in ('ag-gm@example.invalid', 'ag-mgr@example.invalid',
  'ag-staff@example.invalid', 'ag-deputy@example.invalid');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ag-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

-- Structure: GM (top) > Müdür > Uzman, plus Yedek (deputy of the manager) under the GM.
insert into public.organizations (tenant_id, name) values (pg_temp.tid('ag-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ag-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000042a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ag-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000042a2', (select id from public.departments where tenant_id = pg_temp.tid('ag-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a3', (select id from public.departments where tenant_id = pg_temp.tid('ag-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000042a2'),
  ('50000000-0000-4000-a000-0000000042a4', (select id from public.departments where tenant_id = pg_temp.tid('ag-test-a')), 'Yedek Uzman', '50000000-0000-4000-a000-0000000042a1');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000042a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a1'),
  ('50000000-0000-4000-a000-0000000042a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a2'),
  ('50000000-0000-4000-a000-0000000042a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a3'),
  ('50000000-0000-4000-a000-0000000042a4', 'DP', 'Pınar', 'Aydın', current_date, 'indefinite', '00000000-0000-4000-a000-0000000042a4');

-- Flows (as postgres): one manager (any), manager + GM (all), self-approval person, department head.
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000042a1', pg_temp.tid('ag-test-a'), 'Avans';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000042a1', pg_temp.tid('ag-test-a'), '30000000-0000-4000-a000-0000000042a1', $j${
    "start": "onay", "nodes": {
      "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
      "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$j$::jsonb);
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000042a2', pg_temp.tid('ag-test-a'), 'Çift onay';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000042a2', pg_temp.tid('ag-test-a'), '30000000-0000-4000-a000-0000000042a2',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval', 'quorum', 'all',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager'),
         jsonb_build_object('kind', 'person', 'id', pg_temp.emp('GM'))),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)));
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000042a3', pg_temp.tid('ag-test-a'), 'Kişi onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000042a3', pg_temp.tid('ag-test-a'), '30000000-0000-4000-a000-0000000042a3',
   jsonb_build_object('start', 'onay', 'nodes', jsonb_build_object(
     'onay', jsonb_build_object('type', 'approval',
       'approvers', jsonb_build_array(jsonb_build_object('kind', 'person', 'id', pg_temp.emp('MD'))),
       'approved', 'ok', 'rejected', 'ret'),
     'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)));
insert into public.flows (id, tenant_id, name) select '30000000-0000-4000-a000-0000000042a4', pg_temp.tid('ag-test-a'), 'Müdür onayı';
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('40000000-0000-4000-a000-0000000042a4', pg_temp.tid('ag-test-a'), '30000000-0000-4000-a000-0000000042a4', $j${
    "start": "onay", "nodes": {
      "onay": {"type": "approval", "approvers": [{"kind": "department_head"}], "approved": "ok", "rejected": "ret"},
      "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$j$::jsonb);
-- Versions need publishing for flow_start.
update public.flow_versions set status = 'published', version = 1, published_at = now()
where id in ('40000000-0000-4000-a000-0000000042a1', '40000000-0000-4000-a000-0000000042a2',
  '40000000-0000-4000-a000-0000000042a3', '40000000-0000-4000-a000-0000000042a4');


-- approvals move on when an account is deleted
select set_config('ag.run1', private.flow_start('30000000-0000-4000-a000-0000000042a1', pg_temp.emp('ST'), null, '{"amount": 5000}')::text, true);
select set_config('ag.run2', private.flow_start('30000000-0000-4000-a000-0000000042a2', pg_temp.emp('ST'), null, '{"amount": 5000}')::text, true);
create function pg_temp.waits(k text) returns text language sql as $$
  select string_agg(e.employee_no, ',' order by e.employee_no) from public.flow_approvals a
  join public.employees e on e.id = a.approver_employee_id
  where a.run_id = current_setting(k)::uuid and a.status = 'pending'
$$;
select is(pg_temp.waits('ag.run1'), 'MD', 'the manager is asked first');
select is(pg_temp.waits('ag.run2'), 'GM,MD', 'both are asked');
delete from public.role_assignments where user_id = '00000000-0000-4000-a000-0000000042a2';
delete from auth.users where id = '00000000-0000-4000-a000-0000000042a2';
select is(pg_temp.waits('ag.run1'), 'GM', 'the next manager is asked instead');
select is(pg_temp.waits('ag.run2'), 'GM', 'nobody is asked twice');
select is((select status from public.flow_runs where id = current_setting('ag.run2')::uuid), 'waiting', 'the request goes on');
select is((select count(*)::int from public.notifications where employee_id = pg_temp.emp('GM') and kind = 'approval_requested'
  and run_id = current_setting('ag.run1')::uuid), 1, 'the new approver is told');
select set_config('ag.run3', private.flow_start('30000000-0000-4000-a000-0000000042a1', pg_temp.emp('ST'), null, '{"amount": 5000}')::text, true);
select is(pg_temp.waits('ag.run3'), 'GM', 'a new request skips a manager without an account');
update public.employees set deputy_employee_id = pg_temp.emp('DP') where id = pg_temp.emp('GM');
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('GM');
select is(pg_temp.waits('ag.run1'), 'DP', 'leaving hands approvals to the deputy');
delete from auth.users where id = '00000000-0000-4000-a000-0000000042a4';
select is((select status from public.flow_runs where id = current_setting('ag.run1')::uuid), 'failed',
  'with nobody left the run stops and the owner is told, it does not wait forever');

-- a new account for the same card
select is((select count(*)::int from public.card_without_account('00000000-0000-4000-a000-0000000042a3', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'))),
  0, 'needs members.invite');
select is((select count(*)::int from public.card_without_account('00000000-0000-4000-a000-0000000042b0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'))),
  0, 'another firm cannot');
select is((select full_name from public.card_without_account('00000000-0000-4000-a000-0000000042a0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'))),
  'Selin Koç', 'the owner can');
select is((select count(*)::int from public.card_without_account('00000000-0000-4000-a000-0000000042a0', pg_temp.tid('ag-test-a'), pg_temp.emp('ST'))),
  0, 'a card with an account is not offered');
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000042a5', 'ag-new@example.invalid');
select is(public.link_employee_account('00000000-0000-4000-a000-0000000042b0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'),
  '00000000-0000-4000-a000-0000000042a5', true), 'not_found', 'another firm cannot link');
select is(public.link_employee_account('00000000-0000-4000-a000-0000000042a0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'),
  '00000000-0000-4000-a000-0000000042a3', false), 'taken', 'an account already on another card here is refused');
select is(public.link_employee_account('00000000-0000-4000-a000-0000000042a0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'),
  '00000000-0000-4000-a000-0000000042a5', true), 'ok', 'the new account is linked');
select ok(exists (select 1 from public.employees where id = pg_temp.emp('MD') and user_id = '00000000-0000-4000-a000-0000000042a5')
  and exists (select 1 from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000042a5')
  and exists (select 1 from private.temp_codes where user_id = '00000000-0000-4000-a000-0000000042a5'),
  'card, membership and first code are ready');
select is(public.link_employee_account('00000000-0000-4000-a000-0000000042a0', pg_temp.tid('ag-test-a'), pg_temp.emp('MD'),
  '00000000-0000-4000-a000-0000000042a5', true), 'not_found', 'not twice');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000042a0');
select throws_ok($$select * from public.card_without_account('00000000-0000-4000-a000-0000000042a0', null, null)$$, '42501', null, 'not callable by people');
select throws_ok($$select public.link_employee_account('00000000-0000-4000-a000-0000000042a0', null, null, null, true)$$, '42501', null, 'linking neither');
reset role;

select * from finish();
rollback;
