-- Task owners from the organisation: units, unit managers, positions, people.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000004aa0', 'co-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000004aa1', 'co-gm@example.invalid'),
  ('00000000-0000-4000-a000-000000004aa2', 'co-mgr@example.invalid'),
  ('00000000-0000-4000-a000-000000004aa3', 'co-staff@example.invalid'),
  ('00000000-0000-4000-a000-000000004aa4', 'co-prod@example.invalid'),
  ('00000000-0000-4000-a000-000000004ab0', 'co-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'co-test-a', '00000000-0000-4000-a000-000000004aa0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'co-test-a' and u.email in ('co-gm@example.invalid', 'co-mgr@example.invalid', 'co-staff@example.invalid', 'co-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'co-test-b', '00000000-0000-4000-a000-000000004ab0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('co-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('co-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('co-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-000000004aa1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('co-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-000000004aa2', (select id from public.departments where tenant_id = pg_temp.tid('co-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-000000004aa1'),
  ('50000000-0000-4000-a000-000000004aa3', (select id from public.departments where tenant_id = pg_temp.tid('co-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-000000004aa2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('co-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-000000004aa4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('co-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-000000004aa1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-000000004aa1'),
  ('50000000-0000-4000-a000-000000004aa2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-000000004aa2'),
  ('50000000-0000-4000-a000-000000004aa3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-000000004aa3'),
  ('50000000-0000-4000-a000-000000004aa4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-000000004aa4');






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
insert into public.roles (tenant_id, name) values (pg_temp.tid('co-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('co-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-000000004aa1', id from public.roles where tenant_id = pg_temp.tid('co-test-a') and name = 'Süreç yöneticisi';

insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('50000000-0000-4000-a000-000000004aa4', 'NA', 'Hesapsız', 'Kişi', current_date, 'indefinite');
update public.departments set manager_employee_id = pg_temp.emp('MD') where tenant_id = pg_temp.tid('co-test-a') and name = 'Satış';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-000000004aa9', id, 'Boş Pozisyon' from public.departments where tenant_id = pg_temp.tid('co-test-a') and name = 'Üretim';
create function pg_temp.dep(n text) returns uuid language sql as $$
  select id from public.departments where tenant_id = pg_temp.tid('co-test-a') and name = n
$$;
grant execute on function pg_temp.dep(text) to public;
create function pg_temp.item(title text, who text, owner uuid) returns jsonb language sql as $$
  select jsonb_build_object('title', title, 'who', who, 'owner_id', owner, 'due_days', 0)
$$;
grant execute on function pg_temp.item(text, text, uuid) to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa1');
select throws_ok($$select public.save_checklist_template(pg_temp.tid('co-test-a'), 'onboarding',
  jsonb_build_array(pg_temp.item('x', 'unit', gen_random_uuid())))$$, '22023', null, 'an unknown unit is refused');
select lives_ok($$select public.save_checklist_template(pg_temp.tid('co-test-a'), 'onboarding', jsonb_build_array(
  pg_temp.item('Bilgisayar hazırla', 'unit', pg_temp.dep('Üretim')),
  pg_temp.item('Sözleşme', 'head', pg_temp.dep('Satış')),
  pg_temp.item('Kart bas', 'position', '50000000-0000-4000-a000-000000004aa9')))$$, 'owners come from the organisation');
select is((select jsonb_array_length(people) from public.checklist_owner_options(pg_temp.tid('co-test-a'))
  where who = 'unit' and name = 'Üretim'), 1, 'a unit means its people with an account');
update ctx set run1 = public.start_checklist((select st from ids), 'onboarding', current_date - 1);
select results_eq($$select who, assignee_id is not null, owner_name from public.checklist_tasks_of((select run1 from ctx))$$,
  $$values ('unit', false, 'Üretim'), ('head', true, 'Satış'), ('hr', false, null)$$,
  'a unit stays shared, its manager is fixed, an empty position falls to the holders');
select results_eq($$select next_title, next_owner, jsonb_array_length(waiting) from public.list_checklist_runs(pg_temp.tid('co-test-a'))$$,
  $$values ('Bilgisayar hazırla', 'Üretim', 1)$$, 'the follow-up list says what is next and who is waited for');
select is((select count(*)::int from public.my_checklist_tasks(pg_temp.tid('co-test-a'))), 1, 'holders list only what nobody else holds');
select is((select overdue from public.list_checklist_runs(pg_temp.tid('co-test-a'))), 3, 'overdue counts hand-ticked tasks');
reset role;
select results_eq($$select e.employee_no from public.notifications n join public.employees e on e.id = n.employee_id
  where n.kind = 'checklist_task' and n.data ->> 'run_id' = (select run1::text from ctx) order by 1$$,
  $$values ('GM'), ('MD'), ('PR')$$, 'unit members, the manager and the holders are told');
update ctx set t1 = (select id from public.checklist_tasks where run_id = (select run1 from ctx) and who = 'unit');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa4');
select is((select owner_name from public.my_checklist_tasks(pg_temp.tid('co-test-a'))), 'Üretim', 'a member sees the unit task');
select lives_ok($$select public.add_checklist_comment((select t1 from ctx), 'Hazırlanıyor')$$, 'and can comment');
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa3');
select throws_ok($$select public.complete_checklist_task((select t1 from ctx), true)$$, '42501', null, 'others cannot complete it');
reset role;
select is((select count(*)::int from private.run_checklist_reminders() x(n) where n >= 3), 1, 'overdue reminders reach the same people');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa4');
select lives_ok($$select public.complete_checklist_task((select t1 from ctx), true)$$, 'a member completes it');
select throws_ok($$select * from public.checklist_owner_options(pg_temp.tid('co-test-a'))$$, '42501', null, 'the choices are for holders');
select pg_temp.as_user('00000000-0000-4000-a000-000000004ab0');
select throws_ok($$select * from public.checklist_owner_options(pg_temp.tid('co-test-a'))$$, '42501', null, 'not another firm');
select throws_ok($$select public.complete_checklist_task((select t1 from ctx), false)$$, '42501', null, 'nor its tasks');
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa1');
select lives_ok($$select public.reassign_checklist_task((select id from public.checklist_tasks_of((select run1 from ctx)) where who = 'head'), null)$$, 'a task goes back to the holders');
select is((select count(*)::int from public.checklist_tasks_of((select run1 from ctx)) where who = 'hr'), 2, 'and is theirs');
reset role;

select set_config('request.jwt.claims', '', true);
insert into public.departments (organization_id, name, parent_department_id)
select organization_id, 'Bakım', id from public.departments where tenant_id = pg_temp.tid('co-test-a') and name = 'Satış';
update public.positions set department_id = pg_temp.dep('Bakım') where id = '50000000-0000-4000-a000-000000004aa3';
select is((select count(*)::int from private.checklist_members(pg_temp.tid('co-test-a'), 'unit', pg_temp.dep('Satış'))),
  3, 'a unit includes its sub-units');
update public.checklist_tasks set who = 'person', owner_id = null, done_at = null,
  assignee_id = pg_temp.emp('NA') where id = (select t1 from ctx);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa1');
select is((select count(*)::int from public.my_checklist_tasks(pg_temp.tid('co-test-a')) where id = (select t1 from ctx)),
  1, 'a task of someone without an account is listed for the holders');
reset role;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-000000004aa1');
select public.close_checklist((select run1 from ctx));
update ctx set run2 = public.start_checklist((select st from ids), 'offboarding', current_date);
select is((select status from public.list_checklist_runs(pg_temp.tid('co-test-a')) limit 1), 'open', 'open runs come first');
select results_eq($$select author_name, author_employee_id is not null from public.checklist_comments_of((select t1 from ctx))$$,
  $$values ('Ayşe Kaya', true)$$, 'a comment names its author''s card');
reset role;

select * from finish();
rollback;
