-- Checklists: editing a started list. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ce-test-a', '00000000-0000-4000-a000-0000000048a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ce-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ce-test-b', '00000000-0000-4000-a000-0000000048b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ce-test-a')
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ce-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ce-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000048a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ce-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000048a2', (select id from public.departments where tenant_id = pg_temp.tid('ce-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a3', (select id from public.departments where tenant_id = pg_temp.tid('ce-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000048a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000048a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a2'),
  ('50000000-0000-4000-a000-0000000048a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000048a3');

insert into public.roles (tenant_id, name) values (pg_temp.tid('ce-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('ce-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000048a1', id from public.roles where tenant_id = pg_temp.tid('ce-test-a') and name = 'Süreç yöneticisi';

insert into public.checklist_runs (id, tenant_id, employee_id, kind, anchor_on)
  values ('60000000-0000-4000-a000-0000000048a1', pg_temp.tid('ce-test-a'), pg_temp.emp('ST'), 'onboarding', current_date);
insert into public.checklist_tasks (id, run_id, tenant_id, sort, title, who, assignee_id, due_on, system_check, done_at)
select x.id::uuid, '60000000-0000-4000-a000-0000000048a1', pg_temp.tid('ce-test-a'), x.sort, x.title, x.who, x.a, current_date, x.sys, x.d from (values
  ('70000000-0000-4000-a000-000000004801', 1, 'Yönetici işi', 'manager', pg_temp.emp('MD'), null, null::timestamptz),
  ('70000000-0000-4000-a000-000000004802', 2, 'Biten iş', 'hr', null, null, now()),
  ('70000000-0000-4000-a000-000000004803', 3, 'Kendiliğinden', 'person', pg_temp.emp('ST'), 'documents_confirmed', null)) x(id, sort, title, who, a, sys, d);
create temp table ids as select pg_temp.emp('ST') st, pg_temp.emp('MD') md, gen_random_uuid() nobody;
grant select on ids to authenticated;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a2');
select throws_ok($$select public.add_checklist_task('60000000-0000-4000-a000-0000000048a1', 'X', null, current_date)$$, '42501', null, 'a task owner cannot add tasks');
select throws_ok($$select public.reassign_checklist_task('70000000-0000-4000-a000-000000004801', null)$$, '42501', null, 'nor hand a task over');
select pg_temp.as_user('00000000-0000-4000-a000-0000000048b0');
select throws_ok($$select public.remove_checklist_task('70000000-0000-4000-a000-000000004801')$$, '42501', null, 'another firm cannot remove a task');

select pg_temp.as_user('00000000-0000-4000-a000-0000000048a1');
select lives_ok($$select public.add_checklist_task('60000000-0000-4000-a000-0000000048a1', ' Araç kartını teslim al ', (select st from ids), current_date + 2)$$, 'HR adds a task for one person');
select is((select row(sort, title, who)::text from public.checklist_tasks where title like 'Araç%'), '(4,"Araç kartını teslim al",person)', 'at the end of the list, trimmed');
select throws_ok($$select public.add_checklist_task('60000000-0000-4000-a000-0000000048a1', 'X', (select nobody from ids), current_date)$$, '22023', null, 'the owner must belong to the firm');
select public.reassign_checklist_task('70000000-0000-4000-a000-000000004801', (select st from ids));
select is((select assignee_id from public.checklist_tasks where id = '70000000-0000-4000-a000-000000004801'), (select st from ids), 'a task is handed over');
select throws_ok($$select public.reassign_checklist_task('70000000-0000-4000-a000-000000004803', null)$$, '22023', null, 'a system item is not handed over');
select throws_ok($$select public.remove_checklist_task('70000000-0000-4000-a000-000000004802')$$, '22023', null, 'a finished task is not removed');
select public.remove_checklist_task('70000000-0000-4000-a000-000000004803');
select is((select count(*)::int from public.checklist_tasks where run_id = '60000000-0000-4000-a000-0000000048a1'), 3, 'an unfinished one is');
select public.reassign_checklist_task('70000000-0000-4000-a000-000000004801', null);
select is((select who from public.checklist_tasks where id = '70000000-0000-4000-a000-000000004801'), 'hr', 'and handed to HR');
select public.close_checklist('60000000-0000-4000-a000-0000000048a1');
select throws_ok($$select public.add_checklist_task('60000000-0000-4000-a000-0000000048a1', 'X', null, current_date)$$, '22023', null, 'a closed list does not change');
reset role;
select is((select count(*)::int from public.notifications where kind = 'checklist_task' and employee_id = pg_temp.emp('ST') and data ->> 'title' = '1 görev'), 2, 'the new owner is told each time');

select * from finish();
rollback;
