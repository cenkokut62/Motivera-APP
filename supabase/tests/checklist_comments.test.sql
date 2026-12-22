-- Checklists: comments on a task. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000053a0', 'cm-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000053a1', 'cm-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000053a2', 'cm-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000053a3', 'cm-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000053b0', 'cm-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cc-test-a', '00000000-0000-4000-a000-0000000053a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cc-test-a' and u.email in ('cm-gm@example.invalid', 'cm-mgr@example.invalid', 'cm-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'cc-test-b', '00000000-0000-4000-a000-0000000053b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('cc-test-a')
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000053a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('cc-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000053a2', (select id from public.departments where tenant_id = pg_temp.tid('cc-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000053a1'),
  ('50000000-0000-4000-a000-0000000053a3', (select id from public.departments where tenant_id = pg_temp.tid('cc-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000053a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000053a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000053a1'),
  ('50000000-0000-4000-a000-0000000053a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000053a2'),
  ('50000000-0000-4000-a000-0000000053a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000053a3');

insert into public.roles (tenant_id, name) values (pg_temp.tid('cc-test-a'), 'Süreç yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'checklists.manage' from public.roles where tenant_id = pg_temp.tid('cc-test-a') and name = 'Süreç yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000053a1', id from public.roles where tenant_id = pg_temp.tid('cc-test-a') and name = 'Süreç yöneticisi';

insert into public.checklist_runs (id, tenant_id, employee_id, kind, anchor_on)
  values ('60000000-0000-4000-a000-0000000053a1', pg_temp.tid('cc-test-a'), pg_temp.emp('ST'), 'offboarding', current_date);
insert into public.checklist_tasks (id, run_id, tenant_id, sort, title, who, assignee_id, due_on) values
  ('70000000-0000-4000-a000-000000005301', '60000000-0000-4000-a000-0000000053a1', pg_temp.tid('cc-test-a'), 1, 'Devir notlarını al', 'manager', pg_temp.emp('MD'), current_date);
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.unread(no text) returns int language sql security definer as $$
  select count(*)::int from public.notifications where kind = 'checklist_comment' and read_at is null and employee_id = pg_temp.emp(no)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000053b0');
select throws_ok($$select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', 'X')$$, '42501', null, 'another firm cannot comment');
select throws_ok($$select * from public.checklist_comments_of('70000000-0000-4000-a000-000000005301')$$, '42501', null, 'nor read comments');
select pg_temp.as_user('00000000-0000-4000-a000-0000000053a3');
select throws_ok($$select * from public.checklist_comments_of('70000000-0000-4000-a000-000000005301')$$, '42501', null, 'the person the list is about cannot read a comment on someone else''s task');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a2');
select throws_ok($$select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', '   ')$$, '22023', null, 'an empty comment is refused');
select lives_ok($$select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', ' Cuma günü alacağım ')$$, 'the owner comments');
select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', 'Depo anahtarı eksik');
select is(pg_temp.unread('GM'), 1, 'HR is told once until they read');
select is(pg_temp.unread('MD'), 0, 'the author is not');
select is((select comments from public.my_checklist_tasks((select tenant_id from public.employees where user_id = '00000000-0000-4000-a000-0000000053a2'))), 2, 'the owner''s list counts comments');
select is((select count(*)::int from public.checklist_task_comments), 0, 'an owner without the permission does not read the table directly');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a1');
select results_eq($$select author_name, body, mine, removable from public.checklist_comments_of('70000000-0000-4000-a000-000000005301')$$,
  $$values ('Selin Koç', 'Cuma günü alacağım', false, true), ('Selin Koç', 'Depo anahtarı eksik', false, true)$$, 'HR reads them in order');
select is(pg_temp.unread('GM'), 0, 'which marks the notification read');
select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', 'Yedek anahtar bende');
select is(pg_temp.unread('MD'), 1, 'the owner is told about the answer');
select is((select comments from public.checklist_tasks_of('60000000-0000-4000-a000-0000000053a1')), 3, 'the run counts comments');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a2');
select throws_ok($$select public.remove_checklist_comment((select id from public.checklist_comments_of('70000000-0000-4000-a000-000000005301') where not mine))$$, '42501', null, 'an owner cannot remove HR''s comment');
select lives_ok($$select public.remove_checklist_comment((select id from public.checklist_comments_of('70000000-0000-4000-a000-000000005301') where body like 'Depo%'))$$, 'but removes their own');

select pg_temp.as_user('00000000-0000-4000-a000-0000000053a1');
select public.reassign_checklist_task('70000000-0000-4000-a000-000000005301', null);
select pg_temp.as_user('00000000-0000-4000-a000-0000000053a2');
select throws_ok($$select * from public.checklist_comments_of('70000000-0000-4000-a000-000000005301')$$, '42501', null, 'the old owner no longer reads them');
select pg_temp.as_user('00000000-0000-4000-a000-0000000053a1');
select public.close_checklist('60000000-0000-4000-a000-0000000053a1');
select throws_ok($$select public.add_checklist_comment('70000000-0000-4000-a000-000000005301', 'X')$$, '22023', null, 'a closed list takes no comment');
select lives_ok($$select public.remove_checklist_comment((select id from public.checklist_comments_of('70000000-0000-4000-a000-000000005301') limit 1))$$, 'HR still removes one from it');
reset role;

select * from finish();
rollback;
