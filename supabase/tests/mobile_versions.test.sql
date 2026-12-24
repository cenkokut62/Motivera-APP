-- Supported mobile versions (PR 2.4f): HQ with 2FA and hq.mobile.manage only. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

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

-- admin with 2FA
select pg_temp.as_user('00000000-0000-4000-a000-0000000011a0', 'aal2');
select results_eq($$select platform from public.mobile_app_versions order by platform$$,
  $$values ('android'), ('ios')$$, 'admin reads both platforms');
reset role;
create function pg_temp.rec(p jsonb) returns boolean language sql security definer as $$
  select public.record_mobile_release(p) $$;
create function pg_temp.rid(p text) returns uuid language sql security definer as $$
  select id from private.mobile_releases where external_id = p $$;
create function pg_temp.v(p text) returns text language sql security definer as $$
  select coalesce(version, '-') from private.mobile_releases where external_id = p $$;
create function pg_temp.app() returns text language sql security definer as $$
  select min_version || ' ' || latest_version || ' ' || coalesce(note, '-') from public.mobile_app_versions where platform = 'ios' $$;
create function pg_temp.audits(p_table text) returns integer language sql security definer as $$
  select count(*)::int from public.audit_log where table_name = p_table
    and actor_user_id = '00000000-0000-4000-a000-0000000011a0' and new_data ->> 'latest_version' is distinct from '0.0.0' $$;
delete from private.mobile_config_daily;
delete from private.mobile_releases;
update public.mobile_app_versions set min_version = '0.0.0', latest_version = '0.0.0', store_url = null, note = null;

-- Records from EAS
create function pg_temp.build(p_id text, p_version text, p_more jsonb default '{}') returns boolean language sql as $$
  select pg_temp.rec(jsonb_build_object('kind', 'build', 'platform', 'ios', 'status', 'finished', 'external_id', p_id,
    'version', p_version, 'distribution', 'store') || p_more) $$;
select is(pg_temp.build('mv-b1', '1.2.0', '{"archive_url": "https://e.example/1.ipa"}'), true, 'a build is recorded');
select is(pg_temp.build('mv-b1', '1.2.0'), false, 'the same delivery again is not');
select is((select count(*)::int from private.mobile_releases where external_id = 'mv-b1'), 1, 'one row stays');
select is(pg_temp.app(), '0.0.0 0.0.0 -', 'a finished build changes no version');
select pg_temp.rec('{"kind":"submit","platform":"ios","status":"finished","external_id":"mv-s1","archive_url":"https://e.example/1.ipa"}');
select is(pg_temp.v('mv-s1'), '1.2.0', 'a submission takes the version of the build with its file');
select pg_temp.rec('{"kind":"submit","platform":"ios","status":"finished","external_id":"mv-s2","build_external_id":"mv-b2"}');
select is(pg_temp.v('mv-s2'), '-', 'without a known build it has none');
select pg_temp.build('mv-b2', '1.4.1');
select is(pg_temp.v('mv-s2'), '1.4.1', 'until the build arrives');
select is(pg_temp.app(), '0.0.0 0.0.0 -', 'a finished submission changes no version either');
select pg_temp.build('mv-b3', '1.5.0', '{"distribution": "internal"}');
select pg_temp.build('mv-b4', '1.5.0', '{"status": "errored"}');
select pg_temp.rec(jsonb_build_object('kind', 'update', 'platform', p, 'status', 'finished', 'external_id', 'mv-u1'))
  from unnest('{ios,android}'::text[]) p;
select is((select count(*)::int from private.mobile_releases where external_id = 'mv-u1'), 2, 'one update group covers both platforms');

-- What HQ may do
set local role authenticated;
select throws_ok($$update public.mobile_app_versions set min_version = '9.0.0'$$, '42501', null, 'no direct change');
select throws_ok($$select public.record_mobile_release('{}')$$, '42501', null, 'records come from the BFF only');
select throws_ok($$select public.count_mobile_requests('[]')$$, '42501', null, 'counters too');
select throws_ok($$select public.hq_mobile_store_live(pg_temp.rid('mv-b3'), null)$$, '22023', null, 'an internal build is never in the store');
select throws_ok($$select public.hq_mobile_store_live(pg_temp.rid('mv-b4'), null)$$, '22023', null, 'nor a failed one');
select throws_ok($$select public.hq_mobile_store_live(gen_random_uuid(), null)$$, 'P0002', null, 'nor an unknown one');
select public.hq_mobile_store_live(pg_temp.rid('mv-b1'), null);
select public.hq_mobile_store_live(pg_temp.rid('mv-b2'), ' Daha hızlı açılış ');
select is(pg_temp.app(), '0.0.0 1.4.1 Daha hızlı açılış', 'marking a version live makes it the latest');
select throws_ok($$select public.hq_mobile_store_live(pg_temp.rid('mv-b1'), null)$$, '22023', null, 'an older one does not go back');
select throws_ok($$select public.hq_mobile_min('ios', '1.2.0')$$, '22023', null, 'no minimum without a store address');
select throws_ok($$select public.hq_mobile_save('ios', 'son', null, null)$$, '22023', null, 'a version has three numbers');
select throws_ok($$select public.hq_mobile_save('ios', '1.4.1', null, repeat('a', 201))$$, '23514', null, 'a note has 200 characters');
select public.hq_mobile_save('ios', '1.4.1', 'https://apps.apple.com/tr/app/motivera/id0000000000', null);
select throws_ok($$select public.hq_mobile_min('ios', '1.3.0')$$, '22023', null, 'the minimum must be live');
select public.hq_mobile_min('ios', '1.2.0');
select is(pg_temp.app(), '1.2.0 1.4.1 -', 'an older live version can be the minimum');
select throws_ok($$select public.hq_mobile_save('ios', '1.4.1', '', null)$$, '22023', null, 'the address stays while apps are blocked');
select throws_ok($$select public.hq_mobile_save('ios', '1.0.0', 'https://a.example', null)$$, '23514', null, 'the latest stays above the minimum');
select is(pg_temp.audits('mobile_app_versions'), 4, 'every change is in the audit log');
select is(pg_temp.audits('mobile_releases'), 2, 'so is going live');

-- Counters
reset role;
select public.count_mobile_requests(jsonb_build_array(
  jsonb_build_object('day', d, 'platform', 'ios', 'version', '1.2.0', 'update', '', 'n', 3),
  jsonb_build_object('day', d, 'platform', 'ios', 'version', '1.2.0', 'update', 'mv-u1', 'n', 2),
  jsonb_build_object('day', d, 'platform', 'ios', 'version', '7.7.7', 'update', 'x', 'n', 1),
  jsonb_build_object('day', d, 'platform', 'ios', 'version', '8.8.8', 'update', 'y', 'n', 1)))
from (select (now() at time zone 'Europe/Istanbul')::date as d) t, generate_series(1, 2);
select results_eq($$select version, update_id, requests from private.mobile_config_daily order by 1, 2$$,
  $$values ('1.2.0', '', 6::bigint), ('1.2.0', 'mv-u1', 4), ('unknown', 'unknown', 4)$$, 'daily totals, unknown versions in one row');
set local role authenticated;
select is((select p -> 'live_versions' from jsonb_array_elements(public.hq_mobile()) p where p ->> 'platform' = 'ios'),
  '["1.4.1", "1.2.0"]'::jsonb, 'HQ reads the versions it can choose');
select is((select sum((q ->> 'n')::int)::int from jsonb_array_elements(public.hq_mobile()) p, jsonb_array_elements(p -> 'requests') q),
  14, 'and the requests');
select pg_temp.rec(jsonb_build_object('kind', 'update', 'platform', 'ios', 'status', 'finished', 'external_id', 'mv-u' || c,
  'channel', c, 'message', c, 'created_at', now() + case c when 'preview' then interval '1 hour' else '0' end))
  from unnest('{production,preview}'::text[]) c;
select is((select p -> 'last_update' ->> 'message' from jsonb_array_elements(public.hq_mobile()) p where p ->> 'platform' = 'ios'),
  'production', 'a newer preview update is not the last one people got');
select public.hq_mobile_min('ios', '0.0.0');
select is(pg_temp.app(), '0.0.0 1.4.1 -', 'the minimum can always be taken away');

-- no 2FA, no permission
select pg_temp.as_user('00000000-0000-4000-a000-0000000011a0', 'aal1');
select is_empty($$select 1 from public.mobile_app_versions$$, 'nothing without 2FA');
select pg_temp.as_user('00000000-0000-4000-a000-0000000011b0', 'aal2');
select throws_ok($$select public.hq_mobile()$$, '42501', null, 'support without the key cannot open the page');
select throws_ok($$select public.hq_mobile_min('ios', '0.0.0')$$, '42501', null, 'nor change it');
select is_empty($$select 1 from public.mobile_app_versions$$, 'support without the key reads nothing');

-- tenant users and anon
select pg_temp.as_user('00000000-0000-4000-a000-0000000011c0', 'aal2');
select is_empty($$select 1 from public.mobile_app_versions$$, 'a tenant user reads nothing');
reset role;
set local role anon;
select throws_ok($$select 1 from public.mobile_app_versions$$, '42501', null, 'anon has no access');
reset role;

select * from finish();
rollback;
