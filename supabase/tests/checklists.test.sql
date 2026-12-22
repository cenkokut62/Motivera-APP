-- Onboarding / offboarding checklists. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cl-test-a', '00000000-0000-4000-a000-0000000046a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cl-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'cl-test-b', '00000000-0000-4000-a000-0000000046b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('cl-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cl-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cl-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('cl-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000046a2', (select id from public.departments where tenant_id = pg_temp.tid('cl-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a3', (select id from public.departments where tenant_id = pg_temp.tid('cl-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000046a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('cl-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('cl-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000046a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a2'),
  ('50000000-0000-4000-a000-0000000046a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000046a3'),
  ('50000000-0000-4000-a000-0000000046a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (run1 uuid, run2 uuid, t1 uuid, t2 uuid, t3 uuid, a1 uuid, n int);
grant all on ctx to public;
insert into ctx default values;
create temp table ids (st uuid);
grant all on ids to public;
insert into ids select pg_temp.emp('ST');
-- GM holds the HR permission through a role
insert into public.roles (tenant_id, name) values (pg_temp.tid('cl-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('cl-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000046a1', id from public.roles where tenant_id = pg_temp.tid('cl-test-a') and name = 'Süreç yöneticisi';

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select throws_ok($$select * from public.list_checklist_templates(pg_temp.tid('cl-test-a'))$$, '42501', null, 'staff cannot open the lists');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a1');
select is((select jsonb_array_length(items) from public.list_checklist_templates(pg_temp.tid('cl-test-a')) where kind = 'onboarding'), 7, 'the ready onboarding list appears on first open');
update ctx set run1 = public.start_checklist((select st from ids), 'onboarding', date '2027-03-01');
select is((select count(*)::int from public.checklist_tasks_of((select run1 from ctx))), 7, 'starting copies the items as tasks');
select is((select due_on from public.checklist_tasks_of((select run1 from ctx)) where title like 'İş sözleşmesini%'), date '2027-03-01', 'due dates count from the anchor');
select throws_ok($$select public.start_checklist((select st from ids), 'onboarding', date '2027-03-02')$$, '23505', null, 'one open run per person and kind');
reset role;
select is((select count(*)::int from public.notifications where kind = 'checklist_task' and data ->> 'run_id' = (select run1::text from ctx)), 3, 'person, manager and HR are each told once');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select is((select count(*)::int from public.my_checklist_tasks(pg_temp.tid('cl-test-a'))), 1, 'the person sees only their own manual task');
update ctx set t1 = (select id from public.my_checklist_tasks(pg_temp.tid('cl-test-a')) limit 1);
select public.complete_checklist_task((select t1 from ctx), true);
select is((select count(*)::int from public.my_checklist_tasks(pg_temp.tid('cl-test-a'))), 0, 'completing removes it from the list');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a2');
update ctx set t2 = (select id from public.my_checklist_tasks(pg_temp.tid('cl-test-a')) limit 1);
select is((select count(*)::int from public.my_checklist_tasks(pg_temp.tid('cl-test-a'))), 2, 'the manager sees the manager tasks');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046b0');
select throws_ok($$select * from public.list_checklist_runs(pg_temp.tid('cl-test-a'))$$, '42501', null, 'another firm sees nothing');

-- offboarding with a system item
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a1');
update ctx set run2 = public.start_checklist((select st from ids), 'offboarding', date '2027-03-10');
reset role;
update ctx set a1 = (select id from public.checklist_tasks where run_id = (select run2 from ctx) and system_check = 'assets_returned');
insert into public.assets (id, tenant_id, tag, name) values ('00000000-0000-4000-a000-0000000046e1', pg_temp.tid('cl-test-a'), 'Z-1', 'Dizüstü');
insert into public.asset_assignments (tenant_id, asset_id, employee_id) values (pg_temp.tid('cl-test-a'), '00000000-0000-4000-a000-0000000046e1', pg_temp.emp('ST'));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a1');
select is((select done from public.checklist_tasks_of((select run2 from ctx)) where id = (select a1 from ctx)), false, 'an open asset keeps the system item open');
reset role;
update public.asset_assignments set returned_at = now() where asset_id = '00000000-0000-4000-a000-0000000046e1';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a1');
select is((select done from public.checklist_tasks_of((select run2 from ctx)) where id = (select a1 from ctx)), true, 'returning it completes the item by itself');
select throws_ok($$select public.complete_checklist_task((select a1 from ctx), true)$$, '22023', null, 'a system item cannot be ticked by hand');
select public.close_checklist((select run2 from ctx));
select is((select status from public.list_checklist_runs(pg_temp.tid('cl-test-a')) where id = (select run2 from ctx)), 'closed', 'a manager closes the run');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select throws_ok($$select public.close_checklist((select run1 from ctx))$$, '42501', null, 'staff cannot close a run');
reset role;

select * from finish();
rollback;
