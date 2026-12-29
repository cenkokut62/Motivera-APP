-- Checklists: starting by themselves and a leaver's tasks. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000049a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000049a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000049b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cs-test-a', '00000000-0000-4000-a000-0000000049a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cs-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'cs-test-b', '00000000-0000-4000-a000-0000000049b0');

create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('cs-test-a')
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cs-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cs-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000049a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('cs-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000049a2', (select id from public.departments where tenant_id = pg_temp.tid('cs-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000049a1'),
  ('50000000-0000-4000-a000-0000000049a3', (select id from public.departments where tenant_id = pg_temp.tid('cs-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000049a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000049a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000049a1'),
  ('50000000-0000-4000-a000-0000000049a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000049a2'),
  ('50000000-0000-4000-a000-0000000049a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000049a3');

insert into public.roles (tenant_id, name) values (pg_temp.tid('cs-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('cs-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000049a1', id from public.roles where tenant_id = pg_temp.tid('cs-test-a') and name = 'Süreç yöneticisi';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.hire(no text, hired date) returns void language sql as $$
  insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
  values ('50000000-0000-4000-a000-0000000049a3', no, 'Deniz', 'Aydın', hired, 'indefinite')
$$;
create function pg_temp.runs(no text, k text) returns int language sql as $$
  select count(*)::int from public.checklist_runs where employee_id = pg_temp.emp(no) and kind = k
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000049a2');
select throws_ok($$select public.set_checklist_auto_start(pg_temp.tid('cs-test-a'), 'onboarding', true)$$, '42501', null, 'staff cannot switch it on');
select pg_temp.as_user('00000000-0000-4000-a000-0000000049b0');
select throws_ok($$select public.set_checklist_auto_start(pg_temp.tid('cs-test-a'), 'onboarding', true)$$, '42501', null, 'nor another firm');
select pg_temp.as_user('00000000-0000-4000-a000-0000000049a1');
select is((select bool_or(auto_start) from public.list_checklist_templates(pg_temp.tid('cs-test-a'))), false, 'off by default');
reset role;
select pg_temp.hire('N1', current_date);
select is(pg_temp.runs('N1', 'onboarding'), 0, 'nothing starts while it is off');

set local role authenticated;
select public.set_checklist_auto_start(pg_temp.tid('cs-test-a'), 'onboarding', true);
select public.set_checklist_auto_start(pg_temp.tid('cs-test-a'), 'offboarding', true);
reset role;
select pg_temp.hire('N2', current_date + 5);
select pg_temp.hire('N3', current_date - 8);
select is(pg_temp.runs('N2', 'onboarding'), 1, 'a new person gets the list');
select is((select due_on from public.checklist_tasks t join public.checklist_runs r on r.id = t.run_id
  where r.employee_id = pg_temp.emp('N2') and t.title like 'İş sözleşmesini%'), current_date + 5, 'counted from the hire date');
select is(pg_temp.runs('N3', 'onboarding'), 0, 'existing staff added later does not');

-- the manager (MD) leaves: exit list starts with the leave date, and their tasks go to HR
select is((select count(*)::int from public.checklist_tasks where assignee_id = pg_temp.emp('MD')), 2, 'the manager owns two tasks');
-- From here the database itself writes: no signed-in user is left over.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'leaving' where id = pg_temp.emp('MD');
select is(pg_temp.runs('MD', 'offboarding'), 0, 'no exit list without a leave date');
update public.employees set leave_date = current_date + 3 where id = pg_temp.emp('MD');
update public.employees set status = 'left', leave_reason = '03' where id = pg_temp.emp('MD');
select is(pg_temp.runs('MD', 'offboarding'), 1, 'one exit list, not a second one at the last step');
select is((select count(*)::int from public.checklist_tasks where assignee_id = pg_temp.emp('MD') and system_check is null and done_at is null), 0, 'no task stays with the leaver');
select is((select count(*)::int from public.notifications where kind = 'checklist_task' and employee_id = pg_temp.emp('GM') and data = '{"title": "2 görev"}'), 1, 'HR is told once about the taken over tasks');

-- a list started after the person left has no task for them
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('N1');
select is((select count(*)::int from public.checklist_tasks t join public.checklist_runs r on r.id = t.run_id
  where r.employee_id = pg_temp.emp('N1') and t.assignee_id = r.employee_id), 0, 'a leaver gets no task of their own');

-- an empty list never blocks the card
delete from public.checklist_template_items where tenant_id = pg_temp.tid('cs-test-a');
select lives_ok($$update public.employees set status = 'leaving', leave_date = current_date where id = pg_temp.emp('ST')$$, 'an empty list starts nothing and does not fail');

select * from finish();
rollback;
