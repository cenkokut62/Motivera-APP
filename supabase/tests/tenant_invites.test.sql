-- A firm opened by HQ's invite: who may do what, the address it holds, one use, and the trial that starts on accept.
-- Runs on the live DB inside one transaction and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000076c1', 'ti-hq-view@example.invalid', null, '{}'),
  ('00000000-0000-4000-a000-0000000076c2', 'ti-hq-all@example.invalid', null, '{}'),
  ('00000000-0000-4000-a000-0000000076a0', 'ti-other@example.invalid', null, '{}'),
  ('00000000-0000-4000-a000-0000000076a1', 'ti-new@example.invalid', null, '{"full_name": "Selin Kaya"}'),
  ('00000000-0000-4000-a000-0000000076a2', 'ti-old@example.invalid', '905320007602', '{"full_name": "Burak Yıldız"}');
insert into public.hq_staff (user_id) select id from auth.users where email like 'ti-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000076c1', 'Davet gören'), ('20000000-0000-4000-a000-0000000076c2', 'Davet eden');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000076c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000076c2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000076c2', 'hq.tenants.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000076c1', '20000000-0000-4000-a000-0000000076c1'),
  ('00000000-0000-4000-a000-0000000076c2', '20000000-0000-4000-a000-0000000076c2');
create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000076' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.h(p text) returns text language sql as $$ select repeat(p, 64) $$;
create function pg_temp.invite_id(p_slug text) returns uuid language sql security definer as $$
  select id from private.tenant_invites where slug = p_slug
$$;
create function pg_temp.accept(p_hash text, p_uid text, p_phone text) returns text language sql as $$
  select public.accept_tenant_invite(pg_temp.h(p_hash), ('00000000-0000-4000-a000-0000000076' || p_uid)::uuid, p_phone,
    'example.invalid', true, '11-50', 'textile', 'owner', '1.7', false)
$$;
select create_tenant_signup('00000000-0000-4000-a000-0000000076a0', 'Dolu Firma', 'ti-taken', '+905320007600',
  'example.invalid', true, '1-10', 'retail', 'owner', null, '1.7', false);

-- Inviting
select is(create_tenant_invite('00000000-0000-4000-a000-0000000076c2', 'Dolu Firma', 'ti-taken', 'Selin Kaya',
  'ti-new@example.invalid', pg_temp.h('0')) ->> 'error', 'slug', 'an address in use cannot be promised');
select ok(create_tenant_invite('00000000-0000-4000-a000-0000000076c2', ' Kaya Tekstil ', 'ti-kaya', 'Selin Kaya',
  'TI-New@example.invalid', pg_temp.h('1')) ? 'id', 'an invite is made');
select is(create_tenant_invite('00000000-0000-4000-a000-0000000076c2', 'Kaya İki', 'ti-kaya-iki', 'Selin Kaya',
  'ti-new@example.invalid', pg_temp.h('2')) ->> 'error', 'invited', 'one open invite per address');
select is((select count(*)::int from public.tenants where slug = 'ti-kaya'), 0, 'no firm exists yet');

-- The address is held
select is(signup_conflicts('ti-kaya', '', ''), array['slug'], 'signup sees the address as taken');
select throws_ok($$select create_tenant_with_owner('Kapan', 'ti-kaya', '00000000-0000-4000-a000-0000000076a0')$$,
  '23505', null, 'a firm cannot be created on it');
select throws_ok($$update public.tenants set slug = 'ti-kaya' where slug = 'ti-taken'$$, '23505', null,
  'nor can a firm move to it');
select pg_temp.as_user('a0');
select is(private.tenant_slug_available((select id from public.tenants where slug = 'ti-taken'), 'ti-kaya'), false,
  'and the owner of a firm is told so');

-- Who may do what
set local role authenticated;
select throws_ok('select public.hq_tenant_invites()', '42501', null, 'a firm owner does not see invites');
select throws_ok('select public.hq_cancel_tenant_invite(gen_random_uuid())', '42501', null, 'nor cancel one');
select throws_ok('select * from private.tenant_invites', '42501', null, 'nor read the table');
select pg_temp.as_user('c2', 'aal1');
select throws_ok('select public.hq_tenant_invites()', '42501', null, 'nothing without the second factor');
select pg_temp.as_user('c1');
select is(jsonb_path_query_array(public.hq_tenant_invites(), '$[*] ? (@.slug == "ti-kaya").owner_name'),
  '["Selin Kaya"]'::jsonb, 'HQ that sees firms sees open invites');
select is(position(pg_temp.h('1') in public.hq_tenant_invites()::text), 0, 'without the hash of the link');
select throws_ok(format('select public.hq_cancel_tenant_invite(%L)', pg_temp.invite_id('ti-kaya')), '42501', null,
  'but may not cancel');
select pg_temp.as_user('c2');
select throws_ok($$select create_tenant_invite(auth.uid(), 'X Firma', 'ti-x', 'Ad Soyad', 'x@example.invalid', repeat('a', 64))$$,
  '42501', null, 'nobody of HQ can make an invite with a link they know');
select throws_ok(format($$select renew_tenant_invite(auth.uid(), %L, repeat('a', 64))$$, pg_temp.invite_id('ti-kaya')),
  '42501', null, 'nor give one a link they know');
select throws_ok($$select pg_temp.accept('1', 'a1', '+905320007601')$$, '42501', null, 'nor accept for the owner');
reset role;

-- A new link ends the old one
select is(renew_tenant_invite('00000000-0000-4000-a000-0000000076c2', pg_temp.invite_id('ti-kaya'), pg_temp.h('3'))
  ->> 'owner_email', 'ti-new@example.invalid', 'an invite is sent again');
select is_empty($$select * from tenant_invite(repeat('1', 64))$$, 'the old link is dead');
select results_eq($$select company_name, has_account, has_phone from tenant_invite(repeat('3', 64))$$,
  $$values ('Kaya Tekstil', true, false)$$, 'the new one shows the firm');

-- Accepting
select throws_ok($$select pg_temp.accept('3', 'a2', '+905320007601')$$, '42501', null, 'only the invited address accepts');
select throws_ok($$select pg_temp.accept('3', 'a1', '+905320007600')$$, '23505', null, 'one trial per phone still holds');
select isnt(pg_temp.invite_id('ti-kaya'), null, 'and a failed try keeps the invite');
update private.tenant_invites set created_at = now() - interval '5 days' where slug = 'ti-kaya';
select is(pg_temp.accept('3', 'a1', '+905320007601'), 'ti-kaya', 'the owner accepts');
select results_eq($$select t.name, t.trial_ends_at = now() + interval '14 days', s.terms_version, u.phone::text
    from public.tenants t join public.tenant_signups s on s.tenant_id = t.id join auth.users u on u.id = t.owner_user_id
    where t.slug = 'ti-kaya'$$,
  $$values ('Kaya Tekstil', true, '1.7', '905320007601')$$, 'the firm opens and its 14 days start now');
select throws_ok($$select pg_temp.accept('3', 'a1', '+905320007601')$$, 'P0002', null, 'an invite works once');

-- An account that already has a number keeps it
select create_tenant_invite('00000000-0000-4000-a000-0000000076c2', 'Yıldız Gıda', 'ti-yildiz', 'Burak Yıldız',
  'ti-old@example.invalid', pg_temp.h('4'));
select pg_temp.accept('4', 'a2', '+905320007699');
select is((select phone::text from auth.users where email = 'ti-old@example.invalid'), '905320007602',
  'an existing number is not replaced');

-- Running out, and cancelling
select create_tenant_invite('00000000-0000-4000-a000-0000000076c2', 'Geç Kalan', 'ti-gec', 'Ece Demir',
  'ti-gec@example.invalid', pg_temp.h('5'));
update private.tenant_invites set expires_at = now() where slug = 'ti-gec';
select is(signup_conflicts('ti-gec', '', ''), '{}'::text[], 'an expired invite lets the address go');
select is_empty($$select * from tenant_invite(repeat('5', 64))$$, 'and its link is dead');
update public.tenants set slug = 'ti-gec' where slug = 'ti-taken';
select is(renew_tenant_invite('00000000-0000-4000-a000-0000000076c2', pg_temp.invite_id('ti-gec'), pg_temp.h('6'))
  ->> 'error', 'slug', 'it cannot be sent again once the address is taken');
select set_config('test.gec', pg_temp.invite_id('ti-gec')::text, true);
set local role authenticated;
select pg_temp.as_user('c2');
select public.hq_cancel_tenant_invite(current_setting('test.gec')::uuid);
reset role;
select is(pg_temp.invite_id('ti-gec'), null, 'HQ cancels it');
select results_eq($$select string_agg(action, ',' order by id), count(old_data) + count(new_data) from public.audit_log
    where table_name = 'tenant_invites' and record_id = current_setting('test.gec')$$,
  $$values ('insert,delete', 0::bigint)$$, 'the log says what happened and holds no name or address');

select * from finish();
rollback;
