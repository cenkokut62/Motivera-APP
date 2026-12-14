-- Panel members: profiles, member removal, invitations, permission listing, login-lock reset.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- owner (a0), HR with the İK role (b0), plain member (c0), other tenant's owner (d0)
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, encrypted_password) values
  ('00000000-0000-4000-a000-0000000002a0', 'mem-owner@example.invalid', '{"full_name":"Ayşe Demir"}', now(), 'x'),
  ('00000000-0000-4000-a000-0000000002b0', 'mem-hr@example.invalid', '{"full_name":"Mehmet Kaya"}', now(), 'x'),
  ('00000000-0000-4000-a000-0000000002c0', 'mem-staff@example.invalid', '{}', null, null),
  ('00000000-0000-4000-a000-0000000002d0', 'mem-other@example.invalid', '{}', now(), 'x');
select create_tenant_with_owner('Kaya Tekstil', 'mem-a', '00000000-0000-4000-a000-0000000002a0');
select create_tenant_with_owner('Ege Gıda', 'mem-b', '00000000-0000-4000-a000-0000000002d0');
create temp table ids as
  select (select id from public.tenants where slug = 'mem-a') a,
         (select id from public.tenants where slug = 'mem-b') b,
         (select r.id from public.roles r join public.tenants t on t.id = r.tenant_id
           where t.slug = 'mem-a' and r.name = 'İK') hr_role,
         (select r.id from public.roles r join public.tenants t on t.id = r.tenant_id
           where t.slug = 'mem-a' and r.name = 'Finans') fin_role;
grant select on ids to public;


-- profiles follow auth.users
select results_eq(
  $$select full_name, activated from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000002a0'$$,
  $$values ('Ayşe Demir'::text, true)$$, 'profile copied with name and activated');
select results_eq(
  $$select activated from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000002c0'$$,
  $$values (false)$$, 'invited user without password is not activated');

-- invitations (service_role functions)
select is(add_invited_member((select a from ids), '00000000-0000-4000-a000-0000000002b0',
  array[(select hr_role from ids)], '00000000-0000-4000-a000-0000000002a0'), true, 'invite adds member with role');
select is(add_invited_member((select a from ids), '00000000-0000-4000-a000-0000000002b0',
  array[(select hr_role from ids)], '00000000-0000-4000-a000-0000000002a0'), false, 'second invite reports existing member');
select add_invited_member((select a from ids), '00000000-0000-4000-a000-0000000002c0', '{}', '00000000-0000-4000-a000-0000000002a0');

-- HR member (members.view/invite/remove via İK role)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002b0","role":"authenticated"}', true);
set local role authenticated;
select results_eq(
  $$select count(*)::int from public.user_profiles$$, $$values (3)$$,
  'HR sees the three profiles of its tenant, not the other tenant');
select ok('members.invite' in (select my_permissions((select a from ids))), 'my_permissions lists held keys');
select is(invite_check('mem-a', array[(select hr_role from ids)]), (select a from ids), 'HR may invite with its own role');
select is(invite_check('mem-b', '{}'), null, 'no invite into another tenant');

-- removal rules
select throws_ok(
  $$delete from public.tenant_members where tenant_id = (select a from ids) and user_id = '00000000-0000-4000-a000-0000000002a0'$$,
  'P0001', null, 'owner cannot be removed');
delete from public.tenant_members where tenant_id = (select a from ids) and user_id = '00000000-0000-4000-a000-0000000002b0';
select results_eq(
  $$select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000002b0'$$,
  $$values (1)$$, 'cannot remove yourself');
delete from public.tenant_members where tenant_id = (select a from ids) and user_id = '00000000-0000-4000-a000-0000000002c0';
select results_eq(
  $$select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000002c0'$$,
  $$values (0)$$, 'HR removes a plain member');

-- plain member without members.view sees only own profile
reset role;
select add_invited_member((select a from ids), '00000000-0000-4000-a000-0000000002c0', '{}', '00000000-0000-4000-a000-0000000002a0');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002c0","role":"authenticated"}', true);
set local role authenticated;
select results_eq($$select count(*)::int from public.user_profiles$$, $$values (1)$$,
  'plain member sees only own profile');

-- a member without members.remove cannot remove anyone
delete from public.tenant_members where tenant_id = (select a from ids) and user_id = '00000000-0000-4000-a000-0000000002b0';
reset role;
select results_eq(
  $$select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000002b0'$$,
  $$values (1)$$, 'member without members.remove removes nobody');

-- holders of a role the remover cannot grant are protected
-- Finans gets audit.view (HR lacks it) and goes to the plain member; HR then tries to remove them.
insert into public.role_permissions (role_id, tenant_id, permission_key)
  values ((select fin_role from ids), (select a from ids), 'audit.view');
insert into public.role_assignments (tenant_id, user_id, role_id)
  values ((select a from ids), '00000000-0000-4000-a000-0000000002c0', (select fin_role from ids));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002b0","role":"authenticated"}', true);
set local role authenticated;
delete from public.tenant_members where tenant_id = (select a from ids) and user_id = '00000000-0000-4000-a000-0000000002c0';
reset role;
select results_eq(
  $$select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000002c0'$$,
  $$values (1)$$, 'cannot remove a member holding a wider role');

-- invitation functions are service_role only
set local role authenticated;
select throws_ok($$select add_invited_member((select a from ids), auth.uid(), '{}', auth.uid())$$, '42501', null,
  'authenticated cannot add members directly');
reset role;

-- a password change lifts the login lock
select count(*) from (select login_failed('mem-hr@example.invalid') r from generate_series(1, 5)) s;
update auth.users set encrypted_password = 'y' where id = '00000000-0000-4000-a000-0000000002b0';
select is(login_locked_until('mem-hr@example.invalid'), null, 'password change clears the lock');

-- realtime: every access table broadcasts; only members may join the tenant topic
select is((select count(*)::int from pg_trigger where tgname = 'notify_access_change'), 4,
  'access tables broadcast changes');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002a0","role":"authenticated"}', true);
set local role authenticated;
select ok(private.can_join_access_topic('tenant:' || (select a from ids) || ':access'), 'member joins its tenant topic');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000002d0","role":"authenticated"}', true);
set local role authenticated;
select ok(not private.can_join_access_topic('tenant:' || (select a from ids) || ':access'),
  'other tenant cannot join the topic');
reset role;

-- anon
set local role anon;
select throws_ok($$select 1 from public.user_profiles$$, '42501', null, 'anon cannot read profiles');

select * from finish();
rollback;
