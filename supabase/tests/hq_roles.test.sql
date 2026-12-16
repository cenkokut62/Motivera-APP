-- HQ roles: 2FA gate, dynamic permissions, grant rule, last-admin guard, tenant users stay out.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

-- admin (a0, "Yönetici"), support (b0, view-only role), tenant owner (c0, not HQ)
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000003a0', 'hq-admin@example.invalid'),
  ('00000000-0000-4000-a000-0000000003b0', 'hq-support@example.invalid'),
  ('00000000-0000-4000-a000-0000000003c0', 'hq-tenant@example.invalid'),
  ('00000000-0000-4000-a000-0000000003d0', 'hq-new@example.invalid');
select create_tenant_with_owner('Kaya Tekstil', 'hq-test-a', '00000000-0000-4000-a000-0000000003c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'hq-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'hq-test-a';

-- Only test users hold HQ roles here, so the last-admin guard can be tested on the live DB.
delete from public.hq_role_assignments where user_id::text not like '00000000-0000-4000-a000-0000000003%';
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000003b0', 'Destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000003b0', 'hq.staff.view'),
  ('20000000-0000-4000-a000-0000000003b0', 'hq.tenants.view');

select is(add_hq_staff('00000000-0000-4000-a000-0000000003a0',
  array[(select id from public.hq_roles where name = 'Yönetici')], null), true, 'add_hq_staff adds admin');
select is(add_hq_staff('00000000-0000-4000-a000-0000000003a0', '{}', null), false,
  'add_hq_staff reports existing staff');
select add_hq_staff('00000000-0000-4000-a000-0000000003b0', array['20000000-0000-4000-a000-0000000003b0'::uuid],
  '00000000-0000-4000-a000-0000000003a0');
select is((select count(*)::int from public.hq_role_permissions rp join public.hq_roles r on r.id = rp.role_id
  where r.name = 'Yönetici'), (select count(*)::int from public.hq_permissions), 'Yönetici holds every HQ key');

-- admin without 2FA: nothing
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000003a0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select my_hq_permissions()$$, 'no HQ permission without 2FA');
select is_empty($$select 1 from public.hq_roles$$, 'roles hidden without 2FA');
select results_eq($$select count(*)::int from public.hq_staff where user_id::text like '00000000-0000-4000-a000-0000000003%'$$,
  $$values (1)$$, 'without 2FA only the own staff row is visible');

-- admin with 2FA
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000003a0","role":"authenticated","aal":"aal2"}', true);
select ok('hq.roles.manage' in (select my_hq_permissions()), 'admin holds hq.roles.manage');
select results_eq($$select count(*)::int from public.hq_staff where user_id::text like '00000000-0000-4000-a000-0000000003%'$$, $$values (2)$$, 'admin lists HQ staff');
select ok(hq_invite_check(array['20000000-0000-4000-a000-0000000003b0'::uuid]), 'admin may invite with Destek');
select lives_ok(
  $$insert into public.hq_role_permissions (role_id, permission_key)
    values ('20000000-0000-4000-a000-0000000003b0', 'hq.email_templates.edit')$$,
  'admin adds a held permission to a role');
select throws_ok(
  $$delete from public.hq_role_assignments where user_id = '00000000-0000-4000-a000-0000000003a0';
    set constraints all immediate$$,
  'P0001', null, 'last admin cannot drop their own admin role');
set constraints all deferred;

-- support with 2FA: read-only
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000003b0","role":"authenticated","aal":"aal2"}', true);
select ok(not hq_invite_check('{}'), 'support cannot invite');
select throws_ok(
  $$insert into public.hq_roles (name) values ('Sahte')$$, '42501', null, 'support cannot create roles');
select throws_ok(
  $$insert into public.hq_role_assignments (user_id, role_id, created_by)
    select '00000000-0000-4000-a000-0000000003b0', id, '00000000-0000-4000-a000-0000000003b0'
    from public.hq_roles where name = 'Yönetici'$$,
  '42501', null, 'support cannot grant themselves Yönetici');
delete from public.hq_staff where user_id = '00000000-0000-4000-a000-0000000003a0';
select results_eq($$select count(*)::int from public.hq_staff where user_id::text like '00000000-0000-4000-a000-0000000003%'$$, $$values (2)$$, 'support cannot remove staff');

-- admin removes support; the grant rule allows it
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000003a0","role":"authenticated","aal":"aal2"}', true);
delete from public.hq_staff where user_id = '00000000-0000-4000-a000-0000000003b0';
select results_eq($$select count(*)::int from public.hq_staff where user_id::text like '00000000-0000-4000-a000-0000000003%'$$, $$values (1)$$, 'admin removes support');
delete from public.hq_staff where user_id = '00000000-0000-4000-a000-0000000003a0';
select results_eq($$select count(*)::int from public.hq_staff where user_id::text like '00000000-0000-4000-a000-0000000003%'$$, $$values (1)$$, 'admin cannot remove themselves');

-- tenant owner (not HQ) even with aal2
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000003c0","role":"authenticated","aal":"aal2"}', true);
select is_empty($$select 1 from public.hq_roles union all select 1 from public.hq_role_assignments$$,
  'tenant user sees no HQ roles or assignments');
select throws_ok($$select add_hq_staff('00000000-0000-4000-a000-0000000003c0', '{}', null)$$,
  '42501', null, 'add_hq_staff is service_role only');

select * from finish();
rollback;
