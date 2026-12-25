-- Package contents: a firm gets what its package has, in the panel, on mobile and in scheduled jobs.
-- Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000061a0', 'pm-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a1', 'pm-hr@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a2', 'pm-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000061b0', 'pm-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pm-test-a', '00000000-0000-4000-a000-0000000061a0');
select create_tenant_with_owner('Başka Firma', 'pm-test-b', '00000000-0000-4000-a000-0000000061b0');
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pm-test-a' and u.email in ('pm-hr@example.invalid', 'pm-staff@example.invalid');
insert into public.organizations (tenant_id, name) values (pg_temp.tid('pm-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('pm-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000061a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('pm-test-a');
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('60000000-0000-4000-a000-0000000061a2', '50000000-0000-4000-a000-0000000061a1', 'ST', 'Burak', 'Yıldız', date '2024-01-01',
   'indefinite', '00000000-0000-4000-a000-0000000061a2');

-- HR's role holds keys of open and closed modules; a second role is there to be handed out.
insert into public.roles (id, tenant_id, name) values
  ('70000000-0000-4000-a000-0000000061a1', pg_temp.tid('pm-test-a'), 'İK'),
  ('70000000-0000-4000-a000-0000000061a2', pg_temp.tid('pm-test-a'), 'İletişim');
insert into public.role_permissions (role_id, tenant_id, permission_key)
select '70000000-0000-4000-a000-0000000061a1'::uuid, pg_temp.tid('pm-test-a'), k
from unnest(array['panel.access', 'announcements.manage', 'employees.documents.view', 'employees.leave.view']) k
union all
select '70000000-0000-4000-a000-0000000061a2'::uuid, pg_temp.tid('pm-test-a'), 'announcements.manage';
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid('pm-test-a'), '00000000-0000-4000-a000-0000000061a1', '70000000-0000-4000-a000-0000000061a1');

insert into public.announcements (id, tenant_id, title, body, status, published_at, publish_at) values
  ('80000000-0000-4000-a000-0000000061a1', pg_temp.tid('pm-test-a'), 'Servis saatleri', 'Yeni saatler', 'published', now(), null),
  ('80000000-0000-4000-a000-0000000061a2', pg_temp.tid('pm-test-a'), 'Bayram', 'Kutlu olsun', 'scheduled', null, now() - interval '1 minute');
insert into public.announcement_recipients (announcement_id, tenant_id, employee_id)
values ('80000000-0000-4000-a000-0000000061a1', pg_temp.tid('pm-test-a'), '60000000-0000-4000-a000-0000000061a2');

-- Two request types: one of the firm's own, one that stands on the expense policy.
insert into public.policies (id, tenant_id, name, template_key)
values ('90000000-0000-4000-a000-0000000061a1', pg_temp.tid('pm-test-a'), 'Masraf Yönetmeliği', 'expense');
insert into public.flows (id, tenant_id, name, policy_id) values
  ('91000000-0000-4000-a000-0000000061a1', pg_temp.tid('pm-test-a'), 'Kartvizit talebi', null),
  ('91000000-0000-4000-a000-0000000061a2', pg_temp.tid('pm-test-a'), 'Masraf', '90000000-0000-4000-a000-0000000061a1');
insert into public.flow_versions (tenant_id, flow_id, definition)
select tenant_id, id, '{"start":"end","nodes":{"end":{"type":"end","outcome":"approved"}},"form":{"fields":[]}}'
from public.flows where tenant_id = pg_temp.tid('pm-test-a');
update public.flow_versions set status = 'published', version = 1 where tenant_id = pg_temp.tid('pm-test-a');

insert into public.plans (id, name, monthly_price, yearly_price, features) values
  ('a0000000-0000-4000-a000-0000000061a1', 'Test Dar Paket', 4900, 49000, array['flows', 'hr_documents']);

-- Trial: no subscription, everything is open.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
select is((select count(*)::int from public.my_features(pg_temp.tid('pm-test-a'))), 19, 'a trial firm has every feature');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a2');
select is((select count(*)::int from public.request_flows(pg_temp.tid('pm-test-a'))), 2, 'and every request type');
reset role;

insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, plan_id, billing_interval, seats, status, polar_modified_at)
values (pg_temp.tid('pm-test-a'), 'pm-test-sub', 'a0000000-0000-4000-a000-0000000061a1', 'month', 1, 'active', now());

-- Owner
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
select results_eq($$select * from public.my_features(pg_temp.tid('pm-test-a')) order by 1$$, $$values ('flows'), ('hr_documents')$$,
  'a subscribed firm has the features of its package');
select ok(not private.has_permission(pg_temp.tid('pm-test-a'), 'announcements.manage'), 'a closed module closes its permission, also for the owner');
select ok(private.has_permission(pg_temp.tid('pm-test-a'), 'employees.documents.view'), 'an open feature stays open');
select ok(private.has_permission(pg_temp.tid('pm-test-a'), 'employees.view'), 'the personnel card is in every package');
select ok(not exists (select 1 from public.my_permissions(pg_temp.tid('pm-test-a')) k
  where private.has_permission(pg_temp.tid('pm-test-a'), k) is not true), 'my_permissions lists open keys only');
select is((select count(*)::int from public.announcements), 0, 'closed rows are not readable');
select throws_ok($$select public.create_flow_from_template(pg_temp.tid('pm-test-a'), 'annual_leave', null)$$, '22023',
  'Bu şablon paketinizde yok', 'a template of a closed module is refused');
select lives_ok($$insert into public.role_assignments (tenant_id, user_id, role_id, created_by) values
  (pg_temp.tid('pm-test-a'), '00000000-0000-4000-a000-0000000061a2', '70000000-0000-4000-a000-0000000061a2', '00000000-0000-4000-a000-0000000061a0')$$,
  'a role with a closed key can still be handed out');
select lives_ok($$insert into public.role_permissions (role_id, tenant_id, permission_key) values
  ('70000000-0000-4000-a000-0000000061a2', pg_temp.tid('pm-test-a'), 'assets.manage')$$, 'and prepared for later');
select throws_ok($$insert into public.saved_reports (tenant_id, owner_id, report, name, period) values
  (pg_temp.tid('pm-test-a'), '00000000-0000-4000-a000-0000000061a0', 'personel', 'Liste', 'this_year')$$, '42501', null,
  'reports are closed');
select is((select count(*)::int from public.employee_report(pg_temp.tid('pm-test-a'))), 0, 'and give no rows');
select is((select count(*)::int from public.my_features(pg_temp.tid('pm-test-b'))), 0, 'another firm''s package is not readable');

-- Role holder: the role alone does not open a closed module.
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select ok(not private.has_permission(pg_temp.tid('pm-test-a'), 'employees.leave.view'), 'a role key of a closed module does nothing');
select ok(private.has_permission(pg_temp.tid('pm-test-a'), 'employees.documents.view'), 'one of an open module works');

-- Employee (mobile): lists come back empty, the home page still answers.
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a2');
select is((select count(*)::int from public.my_announcements(pg_temp.tid('pm-test-a'))), 0, 'no announcements');
select throws_ok($$select * from public.open_announcement('80000000-0000-4000-a000-0000000061a1')$$, '42501', null,
  'an old notification does not open one');
select is((select count(*)::int from public.my_documents(pg_temp.tid('pm-test-a'))), 0, 'no library documents');
select is((select count(*)::int from public.my_assets(pg_temp.tid('pm-test-a'))), 0, 'no assets');
select results_eq($$select name from public.request_flows(pg_temp.tid('pm-test-a'))$$, $$values ('Kartvizit talebi')$$,
  'only request types of the package');
select throws_ok($$select public.start_request(pg_temp.tid('pm-test-a'), '91000000-0000-4000-a000-0000000061a2', '{}')$$, '22023',
  null, 'a closed request type cannot be started');
select ok(public.overview(pg_temp.tid('pm-test-a')) ? 'me', 'the overview works with closed modules');
reset role;

-- Jobs and helpers
select is((select count(*)::int from private.chat_users(pg_temp.tid('pm-test-a'))), 0, 'nobody is in the chat');
select ok(not private.user_has_permission(pg_temp.tid('pm-test-a'), '00000000-0000-4000-a000-0000000061a0', 'assets.manage'),
  'user_has_permission follows the package');
select private.run_scheduled_announcements();
select is((select status::text from public.announcements where id = '80000000-0000-4000-a000-0000000061a2'), 'scheduled',
  'a scheduled announcement waits while the module is closed');

-- Archived packages keep working for their firms; an ended subscription does not limit.
update public.plans set is_active = false where id = 'a0000000-0000-4000-a000-0000000061a1';
select ok(not private.tenant_has_feature(pg_temp.tid('pm-test-a'), 'chat'), 'an archived package still decides');
select ok(private.tenant_has_feature(pg_temp.tid('pm-test-b'), 'chat'), 'another firm is not affected');
update public.plans set features = array['chat', 'announcements'] where id = 'a0000000-0000-4000-a000-0000000061a1';
select ok(private.tenant_has_feature(pg_temp.tid('pm-test-a'), 'chat')
  and not private.tenant_has_feature(pg_temp.tid('pm-test-a'), 'flows'), 'a change of the package applies at once');
update public.tenant_subscriptions set status = 'canceled' where tenant_id = pg_temp.tid('pm-test-a');
select ok(private.tenant_has_feature(pg_temp.tid('pm-test-a'), 'flows'), 'an ended subscription does not limit');

-- The BFF writes packages.
set local role service_role;
select lives_ok($$insert into public.plans (name, monthly_price, yearly_price, features) values ('Test Tam Paket', 1, 1, array['flows', 'leave'])$$,
  'service_role writes a package');
select throws_ok($$insert into public.plans (name, monthly_price, yearly_price, features) values ('Test Hatalı', 1, 1, array['bordro'])$$,
  '23514', null, 'an unknown feature is refused');
select throws_ok($$insert into public.plans (name, monthly_price, yearly_price, features) values ('Test Eksik', 1, 1, array['leave'])$$,
  '23514', null, 'leave needs flows');
reset role;

-- A person keeps their own data when the module closes (doc §15); the firm's side does not.
insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes)
select pg_temp.tid('pm-test-a'), '60000000-0000-4000-a000-0000000061a2', 'Diploma',
  pg_temp.tid('pm-test-a') || '/60000000-0000-4000-a000-0000000061a2/a0000000-0000-4000-a000-0000000061d1.pdf', 'application/pdf', 100;
update public.plans set features = array['flows'] where id = 'a0000000-0000-4000-a000-0000000061a1';
update public.tenant_subscriptions set status = 'active' where tenant_id = pg_temp.tid('pm-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a2');
select is((select count(*)::int from public.employee_documents), 1, 'own documents stay readable');
select is((select count(*)::int from public.employee_leave('60000000-0000-4000-a000-0000000061a2')), 1, 'and the own leave balance');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select is((select count(*)::int from public.employee_documents), 0, 'HR reads no documents of a closed module');
reset role;
update public.role_assignments set scope_type = 'organization',
  scope_id = (select id from public.organizations where tenant_id = pg_temp.tid('pm-test-a'))
where user_id = '00000000-0000-4000-a000-0000000061a1';
set local role authenticated;
select is((select count(*)::int from public.employee_documents), 0, 'nor through a role for one organization');
reset role;

select * from finish();
rollback;
