-- Supported mobile versions (PR 2.4f): HQ with 2FA and hq.mobile.manage only. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000011a0', 'mv-admin@example.invalid'),
  ('00000000-0000-4000-a000-0000000011b0', 'mv-support@example.invalid'),
  ('00000000-0000-4000-a000-0000000011c0', 'mv-tenant@example.invalid');
select create_tenant_with_owner('Kaya Tekstil', 'mv-test-a', '00000000-0000-4000-a000-0000000011c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'mv-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'mv-test-a';
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000011b0', 'Destek MV');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000011b0', 'hq.tenants.view');
select add_hq_staff('00000000-0000-4000-a000-0000000011a0',
  array[(select id from public.hq_roles where name = 'Yönetici')], null);
select add_hq_staff('00000000-0000-4000-a000-0000000011b0', array['20000000-0000-4000-a000-0000000011b0'::uuid],
  '00000000-0000-4000-a000-0000000011a0');

create function pg_temp.as_user(uid text, aal text) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true)
$$;

set local role authenticated;

-- 1-3: admin with 2FA reads and changes; checks hold
select pg_temp.as_user('00000000-0000-4000-a000-0000000011a0', 'aal2');
select results_eq($$select platform from public.mobile_app_versions order by platform$$,
  $$values ('android'), ('ios')$$, 'admin reads both platforms');
update public.mobile_app_versions set min_version = '1.2.0', latest_version = '1.4.1',
  store_url = 'https://apps.apple.com/tr/app/motivera/id0000000000' where platform = 'ios';
select results_eq($$select min_version, latest_version, updated_by from public.mobile_app_versions
    where platform = 'ios'$$,
  $$values ('1.2.0', '1.4.1', '00000000-0000-4000-a000-0000000011a0'::uuid)$$, 'admin sets versions, stamped');
select throws_ok($$update public.mobile_app_versions set min_version = '2.0.0' where platform = 'ios'$$,
  '23514', null, 'minimum cannot be above latest');

-- 4-5: no 2FA, no permission
select pg_temp.as_user('00000000-0000-4000-a000-0000000011a0', 'aal1');
select is_empty($$select 1 from public.mobile_app_versions$$, 'nothing without 2FA');
select pg_temp.as_user('00000000-0000-4000-a000-0000000011b0', 'aal2');
update public.mobile_app_versions set min_version = '0.0.1' where platform = 'android';
select is_empty($$select 1 from public.mobile_app_versions$$, 'support without the key reads nothing');

-- 6-7: tenant users and anon
select pg_temp.as_user('00000000-0000-4000-a000-0000000011c0', 'aal2');
select is_empty($$select 1 from public.mobile_app_versions$$, 'a tenant user reads nothing');
reset role;
set local role anon;
select throws_ok($$select 1 from public.mobile_app_versions$$, '42501', null, 'anon has no access');
reset role;

-- 8: the support user's update did nothing
select results_eq($$select min_version from public.mobile_app_versions where platform = 'android'$$,
  $$values ('0.0.0')$$, 'android is unchanged');

select * from finish();
rollback;
