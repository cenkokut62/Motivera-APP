-- Checklists: overdue reminders. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000047a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a3', 'as-staff@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cr-test-a', '00000000-0000-4000-a000-0000000047a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cr-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('cr-test-a')
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cr-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cr-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('cr-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000047a2', (select id from public.departments where tenant_id = pg_temp.tid('cr-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a3', (select id from public.departments where tenant_id = pg_temp.tid('cr-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000047a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000047a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a2'),
  ('50000000-0000-4000-a000-0000000047a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000047a3');

insert into public.roles (tenant_id, name) values (pg_temp.tid('cr-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('cr-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000047a1', id from public.roles where tenant_id = pg_temp.tid('cr-test-a') and name = 'Süreç yöneticisi';

insert into public.checklist_runs (id, tenant_id, employee_id, kind, anchor_on)
  values ('60000000-0000-4000-a000-0000000047a1', pg_temp.tid('cr-test-a'), pg_temp.emp('ST'), 'onboarding', current_date);
insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, assignee_id, due_on, system_check, done_at)
select '60000000-0000-4000-a000-0000000047a1', pg_temp.tid('cr-test-a'), x.* from (values
  (1, 'ortak', 'hr', null::uuid, current_date - 1, null, null::timestamptz),
  (2, 'eski', 'person', pg_temp.emp('ST'), current_date - 1, null, null),
  (3, 'daha eski', 'person', pg_temp.emp('ST'), current_date - 3, null, null),
  (4, 'bugün', 'person', pg_temp.emp('ST'), current_date, null, null),
  (5, 'bitti', 'person', pg_temp.emp('ST'), current_date - 1, null, now()),
  (6, 'sistem', 'person', pg_temp.emp('ST'), current_date - 1, 'documents_confirmed', null),
  (7, 'ara gün', 'manager', pg_temp.emp('MD'), current_date - 3, null, null)) x;

create function pg_temp.sent(no text) returns text language sql as $$
  select string_agg(data ->> 'title', ',' order by created_at) from public.notifications
  where kind = 'checklist_overdue' and employee_id = pg_temp.emp(no)
$$;
create function pg_temp.clear() returns void language sql as $$
  delete from public.notifications where kind = 'checklist_overdue' and tenant_id = pg_temp.tid('cr-test-a')
$$;

select private.run_checklist_reminders();
select is(pg_temp.sent('ST'), '2 görev', 'one notice counts all open overdue tasks, not done, due today or system ones');
select is(pg_temp.sent('GM'), '1 görev', 'an HR task goes to the permission holder');
select is(pg_temp.sent('MD'), null, 'no notice between the reminder days');

-- the manager leaves: their task falls to HR
select pg_temp.clear();
update public.checklist_tasks set due_on = current_date - 8 where title = 'ara gün' and tenant_id = pg_temp.tid('cr-test-a');
update public.employees set user_id = null where id = pg_temp.emp('MD');
select private.run_checklist_reminders();
select is(pg_temp.sent('MD'), null, 'a person without an account gets nothing');
select is(pg_temp.sent('GM'), '2 görev', 'their task is reminded to HR');

select pg_temp.clear();
update public.checklist_tasks set due_on = current_date - 22 where tenant_id = pg_temp.tid('cr-test-a');
select private.run_checklist_reminders();
select is((select count(*)::int from public.notifications where kind = 'checklist_overdue' and tenant_id = pg_temp.tid('cr-test-a')), 0, 'no reminder after the third');

update public.checklist_tasks set due_on = current_date - 1 where tenant_id = pg_temp.tid('cr-test-a');
update public.checklist_runs set status = 'closed', closed_at = now() where tenant_id = pg_temp.tid('cr-test-a');
select private.run_checklist_reminders();
select is((select count(*)::int from public.notifications where kind = 'checklist_overdue' and tenant_id = pg_temp.tid('cr-test-a')), 0, 'a closed list is quiet');

select ok(not has_function_privilege('authenticated', 'private.run_checklist_reminders()', 'execute'), 'clients cannot start the job');
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  and (has_table_privilege('anon', c.oid, 'truncate, trigger, references, maintain')
    or has_table_privilege('authenticated', c.oid, 'truncate, trigger, references, maintain'))), 0,
  'client roles cannot truncate or attach triggers to any table');

select * from finish();
rollback;
