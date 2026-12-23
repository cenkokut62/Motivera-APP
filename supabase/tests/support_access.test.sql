-- Support access: who may open the door, who gets in, what stays closed, what is recorded. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(75);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000058a0', 'sa-owner-a@example.invalid', '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-0000000058a1', 'sa-ofis@example.invalid', '{}'),
  ('00000000-0000-4000-a000-0000000058b0', 'sa-owner-b@example.invalid', '{}'),
  ('00000000-0000-4000-a000-0000000058c0', 'sa-hq-view@example.invalid', '{"full_name":"Ece Tan"}'),
  ('00000000-0000-4000-a000-0000000058c1', 'sa-hq-one@example.invalid', '{"full_name":"Bora Kaya"}'),
  ('00000000-0000-4000-a000-0000000058c2', 'sa-hq-noname@example.invalid', '{}');
insert into auth.sessions (id, user_id, aal) values
  ('58000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000058c1', 'aal2'),
  ('58000000-0000-4000-c000-0000000000d1', '00000000-0000-4000-a000-0000000058c1', 'aal2'),
  ('58000000-0000-4000-c000-0000000000c0', '00000000-0000-4000-a000-0000000058c0', 'aal2'),
  ('58000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000058c2', 'aal2');
select create_tenant_with_owner('Deneme Gıda', 'sa-test-a', '00000000-0000-4000-a000-0000000058a0');
select create_tenant_with_owner('Başka Firma', 'sa-test-b', '00000000-0000-4000-a000-0000000058b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
  values (pg_temp.tid('sa-test-a'), '00000000-0000-4000-a000-0000000058a1');
insert into public.roles (tenant_id, name) values (pg_temp.tid('sa-test-a'), 'Ofis'), (pg_temp.tid('sa-test-a'), 'Bordro');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, k from public.roles, unnest(array['panel.access', 'employees.view']) k
  where tenant_id = pg_temp.tid('sa-test-a') and name = 'Ofis'
  union all select id, tenant_id, 'employees.payroll.view' from public.roles
  where tenant_id = pg_temp.tid('sa-test-a') and name = 'Bordro';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000058a1', id from public.roles
  where tenant_id = pg_temp.tid('sa-test-a') and name = 'Ofis';
update public.tenants set payroll_data_enabled = true, special_data_enabled = true where id = pg_temp.tid('sa-test-a');

insert into public.organizations (tenant_id, name) values (pg_temp.tid('sa-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
  select id, 'Operasyon' from public.organizations where tenant_id = pg_temp.tid('sa-test-a');
insert into public.positions (department_id, name)
  select id, 'Uzman' from public.departments where tenant_id = pg_temp.tid('sa-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
  select p.id, u.no, u.fn, u.ln, '2025-03-01', 'indefinite', u.id from public.positions p,
    (values ('00000000-0000-4000-a000-0000000058a0'::uuid, '1', 'Selin', 'Aydın'),
      ('00000000-0000-4000-a000-0000000058a1'::uuid, '2', 'Deniz', 'Karaca')) u(id, no, fn, ln)
  where p.tenant_id = pg_temp.tid('sa-test-a');
insert into public.employee_personal (employee_id, mobile_phone, city)
  select id, '+90532111980' || employee_no, 'Muğla' from public.employees where tenant_id = pg_temp.tid('sa-test-a')
  on conflict (employee_id) do update set city = excluded.city;
insert into public.flows (tenant_id, name) values (pg_temp.tid('sa-test-a'), 'Avans'), (pg_temp.tid('sa-test-a'), 'Malzeme');
insert into public.flow_versions (tenant_id, flow_id, status, version, definition)
  select tenant_id, id, 'published', 1, case name when 'Avans' then '{"form":{"fields":[{"key":"amt","type":"money","label":"Tutar"}]},"nodes":{"m":{"type":"read","source":"salary","fields":{"n":"net"}}}}'
    else '{"form":{"fields":[{"key":"amt","type":"money","label":"Tutar"}]},"nodes":{"m":{"type":"read","source":"employee","fields":{"n":"title"}}}}' end::jsonb
  from public.flows where tenant_id = pg_temp.tid('sa-test-a');
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, context)
  select v.tenant_id, v.id, e.id, 'completed', '{"input":{"amt":100},"vars":{"half":15000}}' from public.flow_versions v
  join public.employees e on e.tenant_id = v.tenant_id and e.employee_no = '2' where v.tenant_id = pg_temp.tid('sa-test-a');
insert into public.flow_run_steps (tenant_id, run_id, seq, node_id, node_type, output)
  select tenant_id, id, 1, 'm', 'read', '{}' from public.flow_runs where tenant_id = pg_temp.tid('sa-test-a');

insert into public.hq_staff (user_id) select id from auth.users where email like 'sa-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000058c0', 'Firma izleme deneme'), ('20000000-0000-4000-a000-0000000058c1', 'Panel erişimi deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000058c0', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000058c1', 'hq.tenants.access');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000058c0', '20000000-0000-4000-a000-0000000058c0'),
  ('00000000-0000-4000-a000-0000000058c1', '20000000-0000-4000-a000-0000000058c1'),
  ('00000000-0000-4000-a000-0000000058c2', '20000000-0000-4000-a000-0000000058c1');

create function pg_temp.as_user(uid text, login text default null, aal text default null) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '00000000-0000-4000-a000-0000000058' || uid, 'role', 'authenticated',
    'aal', coalesce(aal, case when login is null then 'aal1' else 'aal2' end),
    'session_id', '58000000-0000-4000-c000-0000000000' || login,
    'exp', extract(epoch from now() + interval '2 hours')::bigint))::text, true)
$$;
create function pg_temp.start(p_slug text default 'sa-test-a') returns uuid language sql as $$
  select id from public.hq_start_support_session(pg_temp.tid(p_slug), 'Rol ekranındaki hatayı inceleme')
$$;
create function pg_temp.minutes() returns int language sql security definer as $$
  select round(extract(epoch from ends_at - now()) / 60)::int from private.support_sessions where ended_at is null
    and tenant_id = (select id from public.tenants where slug = 'sa-test-a')
$$;
create function pg_temp.has(k text) returns boolean language sql as $$ select private.has_permission(pg_temp.tid('sa-test-a'), k) $$;
create function pg_temp.emp() returns uuid language sql security definer as $$
  select id from public.employees where employee_no = '2' and tenant_id = (select id from public.tenants where slug = 'sa-test-a')
$$;
create function pg_temp.sid() returns uuid language sql security definer as $$
  select id from private.support_sessions where tenant_id = (select id from public.tenants where slug = 'sa-test-a') limit 1
$$;
create function pg_temp.salary_run() returns uuid language sql security definer as $$
  select r.id from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
  where f.name = 'Avans' and f.tenant_id = (select id from public.tenants where slug = 'sa-test-a')
$$;
create function pg_temp.flow(n text) returns uuid language sql security definer as $$
  select id from public.flows where name = n and tenant_id = (select id from public.tenants where slug = 'sa-test-a')
$$;

set local role authenticated;

-- The door is closed until the firm opens it
select pg_temp.as_user('c1', 'c1');
select throws_ok($$select pg_temp.start()$$, '55000', null, 'nobody gets in before the firm opens');
select throws_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 7)$$, '42501', null, 'HQ cannot open it');
select pg_temp.as_user('a1');
select throws_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 7)$$, '42501', null, 'nor somebody without settings.edit');
select throws_ok($$select public.support_access(pg_temp.tid('sa-test-a'))$$, '42501', null, 'who does not read the history either');
select pg_temp.as_user('b0');
select throws_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 7)$$, '42501', null, 'nor another firm');
select throws_ok($$select public.support_access(pg_temp.tid('sa-test-a'))$$, '42501', null, 'which has no history of it');
select pg_temp.as_user('a0');
select throws_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 5)$$, '22023', null, 'only 1, 7 or 30 days');
select throws_ok($$update public.tenants set support_access_until = now() + interval '1 year'$$, '42501', null, 'the date is not writable');
select lives_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 7)$$, 'the owner opens it');
select is(((public.support_access(pg_temp.tid('sa-test-a')) ->> 'until')::timestamptz), now() + interval '7 days', 'for seven days');
select throws_ok($$select * from public.hq_support_door(pg_temp.tid('sa-test-a'))$$, '42501', null, 'a firm does not ask the HQ door');
select throws_ok($$select * from public.hq_support_visits()$$, '42501', null, 'nor read the visits to all firms');
select pg_temp.as_user('c1', 'c1');
select results_eq($$select * from public.hq_support_door(pg_temp.tid('sa-test-a'))$$,
  $$values ('sa-test-a', now() + interval '7 days')$$, 'HQ sees that the door is open');
select is((select until from public.hq_support_door(pg_temp.tid('sa-test-b'))), null, 'and that the other one is closed');
select throws_ok($$select * from public.hq_support_visits()$$, '42501', null, 'the list needs hq.tenants.view');

-- Who starts a session
select pg_temp.as_user('c0', 'c0');
select throws_ok($$select pg_temp.start()$$, '42501', null, 'seeing firms is not enough');
select pg_temp.as_user('c1', 'c1', 'aal1');
select throws_ok($$select pg_temp.start()$$, '42501', null, 'without 2FA there is no session');
select pg_temp.as_user('c2', 'c2');
select throws_ok($$select pg_temp.start()$$, '22023', null, 'somebody without a name does not get in');
select pg_temp.as_user('c1', 'c1');
select throws_ok($$select * from public.hq_start_support_session(pg_temp.tid('sa-test-a'), 'kısa')$$, '22023', null, 'a reason is needed');
select throws_ok($$select pg_temp.start('sa-test-b')$$, '55000', null, 'the other firm is still closed');
select is_empty($$select * from public.panel_access('sa-test-a')$$, 'no panel before the session');
select lives_ok($$select pg_temp.start()$$, 'the session starts');
select is(pg_temp.minutes(), 60, 'for one hour');

-- What it opens
select is((select tenant_name from public.panel_access('sa-test-a')), 'Deneme Gıda', 'the panel opens');
select is_empty($$select * from public.panel_access('sa-test-b')$$, 'only of this firm');
select ok(pg_temp.has('settings.edit') and pg_temp.has('roles.edit') and pg_temp.has('employees.edit') and pg_temp.has('flows.manage'), 'work is possible');
select is((select count(*)::int from public.departments where tenant_id = pg_temp.tid('sa-test-a')), 1, 'tables of members open too');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid('sa-test-a')), 2, 'and the staff list');
select lives_ok($$select public.overview(pg_temp.tid('sa-test-a'))$$, 'the start page opens');
select lives_ok($$select * from public.leave_calendar(pg_temp.tid('sa-test-a'), current_date, current_date + 30)$$, 'the leave calendar opens');

-- What stays closed
select is((select count(*)::int from public.my_permissions(pg_temp.tid('sa-test-a')) k
  where k ~ '^employees\.(payroll|special|discipline|personal|documents)\.' or k in ('employees.create', 'members.invite')),
  0, 'closed permissions are not listed');
select is_empty($$select * from public.employee_payroll(pg_temp.emp())$$, 'TCKN, IBAN and salary stay closed');
select throws_ok($$select public.reveal_employee_payroll(pg_temp.emp(), 'national_id')$$, '42501', null, 'also one by one');
select is_empty($$select * from public.employee_special(pg_temp.emp())$$, 'health data stays closed');
select throws_ok($$select public.save_discipline_record(pg_temp.emp(), null, 'warning', current_date, null, 'x')$$, '42501', null, 'discipline stays closed');
select is_empty($$select 1 from public.employee_personal where tenant_id = pg_temp.tid('sa-test-a')$$, 'personal details stay closed');
select throws_ok($$select public.set_support_access(pg_temp.tid('sa-test-a'), 30)$$, '42501', null, 'a session cannot extend its permission');
select throws_ok($$select public.support_open(gen_random_uuid(), pg_temp.tid('sa-test-a'), 'problem', 'normal', 'Konu', 'x')$$, '42501', null, 'nor write a ticket as the firm');
select throws_ok($$select * from public.chat_list(pg_temp.tid('sa-test-a'))$$, '42501', null, 'the chat stays closed');
select throws_ok($$select public.export_tenant_data(pg_temp.tid('sa-test-a'))$$, '42501', null, 'the data copy stays closed');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('sa-test-a'), 'sa-test-yeni')$$, '42501', null, 'the address stays the owner''s');
select throws_ok($$insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
  select tenant_id, '00000000-0000-4000-a000-0000000058a1', id, '00000000-0000-4000-a000-0000000058c1' from public.roles
  where tenant_id = pg_temp.tid('sa-test-a') and name = 'Bordro'$$, '42501', null, 'a role with closed permissions cannot be given');
select is((select count(*)::int from public.flow_runs), 1, 'a request that read the salary is hidden');
select is((select count(*)::int from public.flow_run_steps), 1, 'and its steps');
select throws_ok($$select * from public.request_timeline(pg_temp.salary_run())$$, '42501', null, 'and its story');
select is((select string_agg(flow_name, ',' order by flow_name) from public.money_request_report(pg_temp.tid('sa-test-a'), current_date - 2, current_date + 2)), 'Malzeme', 'the report of money requests leaves it out too');
select matches(private.flow_simulate(pg_temp.flow('Avans'),
  '{"start":"m","nodes":{"m":{"type":"read","source":"salary","fields":{"n":"net"},"next":"e"},"e":{"type":"end","outcome":"completed"}}}', pg_temp.emp(), '{}', '{}') ->> 'error',
  'destek oturumunda', 'the test mode does not read a salary');

-- What is recorded
select lives_ok($$insert into public.cost_centers (tenant_id, name) values (pg_temp.tid('sa-test-a'), 'Depo')$$, 'a change is made');
select lives_ok($$update public.departments set name = 'Saha' where tenant_id = pg_temp.tid('sa-test-a')$$, 'and another');
select lives_ok($$select public.support_page_view(pg_temp.tid('sa-test-a'), 'personel', pg_temp.emp())$$, 'a page is opened');
select throws_ok($$select public.support_page_view(pg_temp.tid('sa-test-a'), 'Ad Soyad')$$, '22023', null, 'the page is a key, not a text');
select pg_temp.as_user('a0');
select results_eq($$select action, table_name from public.support_session_entries(
    (public.support_access(pg_temp.tid('sa-test-a')) #>> '{sessions,0,id}')::uuid) order by id$$,
  $$values ('insert', 'cost_centers'), ('update', 'departments'), ('view', 'panel_page')$$, 'the firm reads what was done');
select pg_temp.as_user('c0', 'c0');
select is((select array[tenant_name, name, open::text] from public.hq_support_visits(null, 100) where tenant_id = pg_temp.tid('sa-test-a') limit 1),
  array['Deneme Gıda', 'Bora Kaya', 'true'], 'HQ finds the visit in the list of all firms');
select is_empty($$select 1 from public.hq_support_visits((select min(started_at) from public.hq_support_visits(null, 100)), 100) v
  join public.hq_support_visits(null, 100) w on w.id = v.id$$, 'the next page repeats nothing');
select pg_temp.as_user('a0');
select is((select x - 'id' - 'started_at' - 'ends_at' from (select public.support_access(pg_temp.tid('sa-test-a')) #> '{sessions,0}') s(x)),
  '{"name":"Bora Kaya","reason":"Rol ekranındaki hatayı inceleme","open":true,"actions":2,"views":1}', 'who, why and how much');
select is((select name from public.audit_people(pg_temp.tid('sa-test-a')) where user_id = '00000000-0000-4000-a000-0000000058c1'),
  'Bora Kaya (Motivera)', 'the audit log names the person');
select is((select count(*)::int from public.notifications where kind = 'support_session'), 1, 'the owner is told');
update public.departments set name = 'Operasyon' where tenant_id = pg_temp.tid('sa-test-a');
select is((select (public.support_access(pg_temp.tid('sa-test-a')) #>> '{sessions,0,actions}')::int), 2, 'the firm''s own changes are not counted');
select pg_temp.as_user('b0');
select throws_ok(format('select * from public.support_session_entries(%L)', pg_temp.sid()), '42501', null, 'another firm reads no entries');

-- It belongs to one sign-in
select pg_temp.as_user('c1', 'd1');
select ok(not pg_temp.has('panel.access'), 'another sign-in of the same person is not in');
select pg_temp.as_user('c1', 'c1', 'aal1');
select ok(not pg_temp.has('panel.access'), 'nor the same one without 2FA');
select pg_temp.as_user('c1');
select ok(not pg_temp.has('members.invite'), 'nor the server acting for the person');

-- How it ends
select pg_temp.as_user('c1', 'c1');
select public.end_support_session((select id from public.hq_start_support_session(pg_temp.tid('sa-test-a'), 'İkinci kez bakmam gerekti')));
select ok(not pg_temp.has('panel.access'), 'the person ends it');
select pg_temp.start();
select ok(pg_temp.has('panel.access'), 'and starts again');
reset role;
update private.support_sessions set ends_at = now() where ended_at is null;
set local role authenticated;
select ok(not pg_temp.has('panel.access'), 'after an hour it is over');
select pg_temp.start();
reset role;
update public.tenants set status = 'locked' where slug = 'sa-test-a';
set local role authenticated;
select ok(not pg_temp.has('panel.access'), 'not in a locked firm');
reset role;
update public.tenants set status = 'active' where slug = 'sa-test-a';
delete from public.hq_role_assignments where user_id = '00000000-0000-4000-a000-0000000058c1';
set local role authenticated;
select ok(not pg_temp.has('panel.access'), 'not after the HQ permission is taken');
reset role;
insert into public.hq_role_assignments (user_id, role_id)
  values ('00000000-0000-4000-a000-0000000058c1', '20000000-0000-4000-a000-0000000058c1');
set local role authenticated;
select ok(pg_temp.has('panel.access'), 'back with it');
select pg_temp.as_user('a0');
select public.set_support_access(pg_temp.tid('sa-test-a'), null);
select is(public.support_access(pg_temp.tid('sa-test-a')) ->> 'until', null, 'the firm closes the door');
select is(public.support_access(pg_temp.tid('sa-test-a')) #>> '{sessions,0,open}', 'false', 'which ends the session');
select pg_temp.as_user('c1', 'c1');
select ok(not pg_temp.has('panel.access'), 'at once');
select throws_ok($$select pg_temp.start()$$, '55000', null, 'and no new one starts');
select pg_temp.as_user('a0');
select public.set_support_access(pg_temp.tid('sa-test-a'), 1);
select pg_temp.as_user('c1', 'c1');
select pg_temp.start();
reset role;
delete from auth.sessions where id = '58000000-0000-4000-c000-0000000000c1';
set local role authenticated;
select ok(not pg_temp.has('panel.access'), 'signing out of HQ ends it');

-- An HQ person who works at the firm keeps to the limits of the session
reset role;
insert into auth.sessions (id, user_id, aal) values
  ('58000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000058c1', 'aal2');
update public.tenants set owner_user_id = '00000000-0000-4000-a000-0000000058c1' where slug = 'sa-test-a';
set local role authenticated;
select ok(pg_temp.has('panel.access') and not pg_temp.has('employees.payroll.reveal'), 'a session closes what the person could see alone');
reset role;
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid('sa-test-a'), '00000000-0000-4000-a000-0000000058c1') on conflict do nothing;
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
  select r.tenant_id, '00000000-0000-4000-a000-0000000058c1', r.id, 'department', d.id
  from public.roles r join public.departments d on d.tenant_id = r.tenant_id
  where r.tenant_id = pg_temp.tid('sa-test-a') and r.name = 'Bordro';
set local role authenticated;
select is_empty($$select * from public.employee_payroll(pg_temp.emp())$$, 'a scoped role of their own opens nothing more');

select * from finish();
rollback;
