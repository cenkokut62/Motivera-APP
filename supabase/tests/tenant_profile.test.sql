-- Firm profile and panel address change. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(41);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000055a0', 'tp-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000055a1', 'tp-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000055a2', 'tp-mobile@example.invalid'),
  ('00000000-0000-4000-a000-0000000055b0', 'tp-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'tp-test-a', '00000000-0000-4000-a000-0000000055a0');
select create_tenant_with_owner('Başka Firma', 'tp-test-b', '00000000-0000-4000-a000-0000000055b0');
create temp table ids as select slug as k, id from public.tenants where slug in ('tp-test-a', 'tp-test-b');
grant select on ids to authenticated;
create function pg_temp.tid(k text) returns uuid language sql as $$ select id from ids where ids.k = $1 $$;
insert into public.tenant_members (tenant_id, user_id) values
  (pg_temp.tid('tp-test-a'), '00000000-0000-4000-a000-0000000055a1'), (pg_temp.tid('tp-test-a'), '00000000-0000-4000-a000-0000000055a2');
insert into public.roles (tenant_id, name) values (pg_temp.tid('tp-test-a'), 'Panel');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'panel.access' from public.roles where tenant_id = pg_temp.tid('tp-test-a') and name = 'Panel';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000055a1', id from public.roles where tenant_id = pg_temp.tid('tp-test-a') and name = 'Panel';
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

select is((select count(*)::int from public.tenant_profiles where tenant_id in (select id from ids)), 2, 'every new firm has a profile');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000055a0');
select lives_ok($$update public.tenant_profiles set legal_name = 'Deneme Gıda A.Ş.', tax_no = '1234567890', province = 'Muğla'$$, 'the owner fills it');
select is((select legal_name from public.tenant_profiles where tenant_id = pg_temp.tid('tp-test-a')), 'Deneme Gıda A.Ş.', 'it is saved');
select is((select count(*)::int from public.tenant_profiles), 1, 'only their own firm is visible');
select is(public.save_national_id(pg_temp.tid('tp-test-a'), '10000000146'), '*********46', 'the owner stores a T.C. number, masked');
select throws_ok($$select public.save_national_id(pg_temp.tid('tp-test-a'), '11111111111')$$, '22023', null, 'a wrong T.C. number is refused');
select throws_ok($$select public.save_national_id(pg_temp.tid('tp-test-b'), '10000000146')$$, '42501', null, 'not for another firm');
update public.tenant_profiles set company_type = 'sole' where tenant_id = pg_temp.tid('tp-test-a');
update public.tenant_profiles set company_type = 'limited' where tenant_id = pg_temp.tid('tp-test-a');
select is((public.my_transfer(pg_temp.tid('tp-test-a')) -> 'invoice' ->> 'national_id_mask'), null, 'leaving sole trader drops the T.C. number');
select is((select count(*) from public.reference_items where list = 'hazard' and detail in ('low', 'medium', 'high')), 2141::bigint, 'hazard classes are loaded');
select lives_ok($$update public.tenant_profiles set neighborhood = 'Taşyaka'$$, 'the neighbourhood is saved');
select is((select count(*) from public.reference_items where list = 'nace'), 2142::bigint, 'every activity code is listed');
select is((select count(*) from public.reference_items where list = 'tax_office'), 1093::bigint, 'every tax office is listed');
select throws_ok($$delete from public.reference_items where list = 'nace'$$, '42501', null, 'the lists are read only');
select throws_ok($$update public.tenant_profiles set tax_no = '10000000146'$$, '23514', null, 'a TCKN is refused');
select throws_ok($$update public.tenant_profiles set logo_path = pg_temp.tid('tp-test-b') || '/00000000-0000-4000-a000-000000000001.webp'$$, '23514', null, 'a logo of another firm is refused');
select throws_ok($$update public.tenant_profiles set tenant_id = pg_temp.tid('tp-test-b')$$, '42501', null, 'the row cannot move to another firm');
select ok((select done from public.setup_steps(pg_temp.tid('tp-test-a')) where step = 'profile'), 'the setup step is done');
select throws_ok($$update public.tenants set slug = 'tp-direct'$$, '42501', null, 'the address changes only through the function');

select pg_temp.as_user('00000000-0000-4000-a000-0000000055a1');
select is((select count(*)::int from public.tenant_profiles), 1, 'a panel user reads the profile');
update public.tenant_profiles set about = 'X';
select is((select about from public.tenant_profiles), null, 'but does not change it');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new')$$, '42501', null, 'nor the address');

select pg_temp.as_user('00000000-0000-4000-a000-0000000055b0');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new')$$, '42501', null, 'another firm''s owner cannot');

select pg_temp.as_user('00000000-0000-4000-a000-0000000055a0');
select ok(not public.tenant_slug_available(pg_temp.tid('tp-test-a'), 'tp-test-b'), 'a used address is not free');
select lives_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new')$$, 'the owner changes the address');
select pg_temp.as_user('00000000-0000-4000-a000-0000000055a1');
select is(public.moved_panel('tp-test-a'), 'tp-new', 'the old address leads a panel user to the new one');
select is((select count(*)::int from public.tenant_old_slugs), 1, 'and shows them in the profile');
select pg_temp.as_user('00000000-0000-4000-a000-0000000055a2');
select is((select count(*)::int from public.tenant_profiles) + (select count(*)::int from public.tenant_old_slugs), 0,
  'a member without panel.access reads neither the profile nor the old addresses');
select is((select count(*)::int from public.my_tenant_logos()), 0, 'a firm without a logo gives no row');
reset role;
update public.tenant_profiles set logo_path = tenant_id || '/00000000-0000-4000-a000-000000000001.webp'
where tenant_id in (select id from ids);
set local role authenticated;
select is((select array_agg(tenant_id) from public.my_tenant_logos()), array[pg_temp.tid('tp-test-a')],
  'every member gets the logo of their own firm only');
select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select is((select count(*)::int from public.my_tenant_logos()), 0, 'without an account there is none');
select ok(not has_function_privilege('anon', 'public.my_tenant_logos()', 'execute'), 'anon cannot call it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000055b0');
select is(public.moved_panel('tp-test-a'), null, 'and tells others nothing');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-b'), 'tp-test-a')$$, '23505', null, 'another firm cannot take it');
reset role;
select is(public.signup_conflicts('tp-test-a', '', ''), array['slug'], 'nor a new signup');
select throws_ok($$select create_tenant_with_owner('X', 'tp-test-a', '00000000-0000-4000-a000-0000000055b0')$$, '23505', null, 'not even past the check');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000055a0');
select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new-2');
select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new-3');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-new-4')$$, '22023', null, 'at most three old addresses');
select lives_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-test-a')$$, 'going back to an old one is possible');
reset role;
update public.tenant_old_slugs set redirects_until = now() - interval '1 minute' where slug = 'tp-new';
select is(public.signup_conflicts('tp-new', '', ''), array[]::text[], 'an expired address is free again');
select lives_ok($$select create_tenant_with_owner('X', 'tp-new', '00000000-0000-4000-a000-0000000055b0')$$, 'and can be taken');

update public.tenants set status = 'locked' where id = pg_temp.tid('tp-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000055a0');
select is((select count(*)::int from public.tenant_profiles), 1, 'the owner reads it while the firm is locked');
select throws_ok($$select public.change_tenant_slug(pg_temp.tid('tp-test-a'), 'tp-locked')$$, '42501', null, 'but cannot move the panel');
reset role;

select * from finish();
rollback;
