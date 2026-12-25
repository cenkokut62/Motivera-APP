-- Two-step sign-in in firm panels (doc §16): what a password alone still opens, the firm's switch, HQ's reset. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(49);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000066a0', 'tf-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000066a1', 'tf-role@example.invalid'),
  ('00000000-0000-4000-a000-0000000066a2', 'tf-scoped@example.invalid'),
  ('00000000-0000-4000-a000-0000000066a3', 'tf-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000066b0', 'tf-other@example.invalid'),
  ('00000000-0000-4000-a000-0000000066c0', 'tf-hq@example.invalid'),
  ('00000000-0000-4000-a000-0000000066c1', 'tf-hq-view@example.invalid');
select create_tenant_with_owner('Deneme Anahtar', 'tf-test-a', '00000000-0000-4000-a000-0000000066a0');
select create_tenant_with_owner('Deneme Komşu', 'tf-test-b', '00000000-0000-4000-a000-0000000066b0');
create function pg_temp.tid(slug text default 'tf-test-a') returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.uid(u text) returns uuid language sql as $$ select ('00000000-0000-4000-a000-0000000066' || u)::uuid $$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = (select id from public.tenants where slug = 'tf-test-a')
$$;
create function pg_temp.as_user(u text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000066' || u,
    'role', 'authenticated', 'aal', aal, 'amr', jsonb_build_array(jsonb_build_object('method', 'password',
      'timestamp', extract(epoch from now())::int)))::text, true)
$$;
create function pg_temp.factor(u text) returns void language sql security definer as $$
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret, friendly_name)
  values (gen_random_uuid(), ('00000000-0000-4000-a000-0000000066' || u)::uuid, 'totp', 'verified', now(), now(), 'x', 'Motivera')
$$;
create function pg_temp.gate(slug text default 'tf-test-a') returns text language sql as $$
  select second_factor from public.panel_access(slug)
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Depo' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (department_id, name) select id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.tenant_members (tenant_id, user_id) select pg_temp.tid(), pg_temp.uid(u) from unnest(array['a1', 'a2', 'a3']) u;
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select p.id, u.no, u.fn, u.ln, '2025-03-01', 'indefinite', u.id from public.positions p,
  (values ('OW', 'Selin', 'Aydın', pg_temp.uid('a0')), ('RL', 'Kemal', 'Arslan', pg_temp.uid('a1')),
    ('SC', 'Pınar', 'Koç', pg_temp.uid('a2')), ('ST', 'Burak', 'Yıldız', pg_temp.uid('a3'))) u(no, fn, ln, id)
where p.tenant_id = pg_temp.tid();
insert into public.roles (tenant_id, name) values (pg_temp.tid(), 'Deneme İK');
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, k from public.roles r, unnest(array['panel.access', 'employees.view', 'employees.create', 'members.invite']) k
where r.tenant_id = pg_temp.tid() and r.name = 'Deneme İK';
insert into public.role_assignments (tenant_id, user_id, role_id) select tenant_id, pg_temp.uid('a1'), id
from public.roles where tenant_id = pg_temp.tid() and name = 'Deneme İK';
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
select r.tenant_id, pg_temp.uid('a2'), r.id, 'organization', o.id from public.roles r join public.organizations o on o.tenant_id = r.tenant_id
where r.tenant_id = pg_temp.tid() and r.name = 'Deneme İK';
insert into public.hq_staff (user_id) values (pg_temp.uid('c0')), (pg_temp.uid('c1'));
insert into public.hq_roles (name) values ('tf deneme devir'), ('tf deneme bakış');
insert into public.hq_role_permissions (role_id, permission_key) select id, k from public.hq_roles,
  unnest(array['hq.tenants.view', 'hq.tenants.transfer']) k where name = 'tf deneme devir';
insert into public.hq_role_permissions (role_id, permission_key) select id, 'hq.tenants.view' from public.hq_roles where name = 'tf deneme bakış';
insert into public.hq_role_assignments (user_id, role_id) select pg_temp.uid('c0'), id from public.hq_roles where name = 'tf deneme devir';
insert into public.hq_role_assignments (user_id, role_id) select pg_temp.uid('c1'), id from public.hq_roles where name = 'tf deneme bakış';

-- Nobody has an app: nothing changes.
set local role authenticated;
select pg_temp.as_user('a0');
select is(pg_temp.gate(), 'ok', 'without an app a password is enough');
select ok(private.has_permission(pg_temp.tid(), 'settings.edit'), 'and opens the owner''s permissions');
select pg_temp.as_user('a3');
select is(pg_temp.gate(), null, 'someone without a panel role is not let in');
select pg_temp.as_user('b0');
select is(pg_temp.gate(), null, 'nor another firm''s owner');
select throws_ok($$select public.set_require_two_factor(pg_temp.tid(), true)$$, '42501', null, 'who cannot switch it either');
reset role;

-- With an app.
select pg_temp.factor(u) from unnest(array['a0', 'a1', 'a2', 'a3']) u;
set local role authenticated;
select pg_temp.as_user('a0');
select is(pg_temp.gate(), 'verify', 'the owner is asked for the code');
select ok(not private.has_permission(pg_temp.tid(), 'employees.view'), 'a password alone holds no permission');
select is((select count(*)::int from public.my_permissions(pg_temp.tid())), 0, 'none at all');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 1, 'only their own card is readable');
select is(public.owned_tenant('tf-test-a'), null, 'billing does not open');
select throws_ok($$select public.export_tenant_data(pg_temp.tid())$$, '42501', 'second factor required', 'nor the data copy');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid(), 'tf-test-c')$$, '42501', 'second factor required', 'nor the address');
select throws_ok($$select public.answer_owner_transfer(pg_temp.tid(), true)$$, '42501', 'second factor required', 'nor a transfer');
select throws_ok($$select * from public.chat_people(pg_temp.tid())$$, '42501', null, 'nor the chat');
select throws_ok($$select public.set_require_two_factor(pg_temp.tid(), true)$$, '42501', null, 'nor the switch');
select pg_temp.as_user('a0', 'aal2');
select is(pg_temp.gate(), 'ok', 'the code opens the panel');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 4, 'with every card');
select is(public.owned_tenant('tf-test-a'), pg_temp.tid(), 'and billing');
select lives_ok($$select public.export_tenant_data(pg_temp.tid())$$, 'and the data copy');
select pg_temp.as_user('a1');
select is(pg_temp.gate(), 'verify', 'a role holder is asked too');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 1, 'and reads only their own card until then');
select pg_temp.as_user('a2');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 1, 'a role for one organization is no way around it');
select ok(not private.has_permission_somewhere(pg_temp.tid(), 'employees.view'), 'in either check');
select pg_temp.as_user('a2', 'aal2');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 4, 'with the code it works as before');

-- The mobile app has no code step; what belongs to the person stays open.
select pg_temp.as_user('a3');
select is((select count(*)::int from public.employees where tenant_id = pg_temp.tid()), 1, 'mobile: own card');
select lives_ok($$select * from public.request_flows(pg_temp.tid())$$, 'mobile: the request list');
select lives_ok($$select * from public.my_approvals(pg_temp.tid())$$, 'mobile: approvals');
select lives_ok($$select * from public.my_checklist_tasks(pg_temp.tid())$$, 'mobile: tasks');
select lives_ok($$select * from public.leave_calendar(pg_temp.tid(), current_date, current_date + 7)$$, 'mobile: the leave calendar');
select lives_ok($$select * from public.employee_leave(pg_temp.emp('ST'))$$, 'mobile: own leave');
select lives_ok($$select * from public.my_announcements(pg_temp.tid())$$, 'mobile: announcements');
reset role;

-- Server functions act for a person the BFF already checked: their claims carry no aal.
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, work_email)
select id, 'NEW', 'Deniz', 'Kaya', '2025-03-01', 'indefinite', 'tf-new@example.invalid' from public.positions where tenant_id = pg_temp.tid();
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
set local role service_role;
select is((select count(*)::int from public.card_without_account(pg_temp.uid('a1'), pg_temp.tid(), pg_temp.emp('NEW'))), 1,
  'opening an account for staff still works');
reset role;
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.uid('a1'), 'role', 'authenticated')::text, true);
set local role authenticated;
select ok(not private.has_permission(pg_temp.tid(), 'members.invite'), 'a sign-in without aal counts as a password alone');
select pg_temp.as_user('a1');
select is((select count(*)::int from public.tenants where slug = 'tf-test-a'), 1, 'the sign-in page finds the firm');
set local role authenticated;
select pg_temp.as_user('a1');
select is((select count(*)::int from public.account_check('tf-test-a')), 0, 'the BFF''s check itself asks for the code');
select pg_temp.as_user('a1', 'aal2');
select is((select count(*)::int from public.account_check('tf-test-a')), 1, 'and passes with it');

-- The firm requires it.
select throws_ok($$select public.set_require_two_factor(pg_temp.tid(), true)$$, '42501', null, 'the switch needs settings.edit');
select throws_ok($$update public.tenants set require_two_factor = true where slug = 'tf-test-a'$$, '42501', null, 'and only through its function');
reset role;
delete from auth.mfa_factors where user_id = pg_temp.uid('a1');
set local role authenticated;
select pg_temp.as_user('a0', 'aal2');
select lives_ok($$select public.set_require_two_factor(pg_temp.tid(), true)$$, 'the owner requires it');
select pg_temp.as_user('a1');
select is(pg_temp.gate(), 'enroll', 'whoever has no app is asked to set one up');
select ok(not private.has_permission(pg_temp.tid(), 'employees.view'), 'and holds nothing until then');
select pg_temp.as_user('b0');
select is(pg_temp.gate('tf-test-b'), 'ok', 'another firm is not affected');

-- HQ helps a person who lost their phone.
select throws_ok($$select public.hq_reset_two_factor(pg_temp.tid(), pg_temp.uid('a0'), 'telefon kayıp')$$, '42501', null, 'a firm cannot reset it');
select pg_temp.as_user('c1', 'aal2');
select throws_ok($$select public.hq_reset_two_factor(pg_temp.tid(), pg_temp.uid('a0'), 'telefon kayıp')$$, '42501', null, 'nor HQ without the permission');
select is((select count(*)::int from public.hq_two_factor_users(pg_temp.tid())), 3, 'HQ sees who uses it');
select pg_temp.as_user('c0', 'aal2');
select throws_ok($$select public.hq_reset_two_factor(pg_temp.tid('tf-test-b'), pg_temp.uid('a0'), 'telefon kayıp')$$, 'P0002', null, 'a person of another firm is refused');
select throws_ok($$select public.hq_reset_two_factor(pg_temp.tid(), pg_temp.uid('a0'), ' ')$$, '22023', null, 'a reason is needed');
select lives_ok($$select public.hq_reset_two_factor(pg_temp.tid(), pg_temp.uid('a0'), 'telefon kayıp')$$, 'HQ resets it');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = pg_temp.uid('a0'))
  + (select count(*)::int from public.audit_log where tenant_id = pg_temp.tid() and table_name = 'two_factor'), 1, 'the app is gone and it is recorded');

select * from finish();
rollback;
