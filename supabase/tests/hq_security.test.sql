-- HQ security screen (doc §16): events, blocks, alerts. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000078a0', 'sec-hq@example.invalid'),
  ('00000000-0000-4000-a000-0000000078b0', 'sec-owner@example.invalid');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000078a0');
insert into public.hq_role_assignments (user_id, role_id)
  select '00000000-0000-4000-a000-0000000078a0', id from public.hq_roles where name = 'Yönetici';
insert into public.tenants (id, name, slug, status, owner_user_id) values
  ('00000000-0000-4000-a000-000000007801', 'Sec Test', 'sec-test-78', 'active', '00000000-0000-4000-a000-0000000078b0');
create function pg_temp.as_user(u text, aal text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000078' || u,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.status() returns text language sql security definer as $$
  select status::text from public.tenants where id = '00000000-0000-4000-a000-000000007801'
$$;
create function pg_temp.move(s text) returns void language sql as $$
  update public.tenants set status = s::public.tenant_status where id = '00000000-0000-4000-a000-000000007801'
$$;
create function pg_temp.block_id(k text) returns uuid language sql security definer as $$
  select id from private.security_blocks where kind = k and lifted_at is null order by created_at desc limit 1
$$;

set local role authenticated;
select pg_temp.as_user('b0', 'aal2');
select throws_ok('select public.hq_security()', '42501', null, 'a firm owner reads nothing');
select throws_ok($$select public.hq_security_block('ip', '203.0.113.9', 'deneme')$$, '42501', null, 'and blocks nothing');

select pg_temp.as_user('a0', 'aal2');
select lives_ok($$select public.hq_security_block('ip', '203.0.113.9', 'deneme saldırısı', 7)$$, 'an address is blocked');
select throws_ok($$select public.hq_security_block('ip', '203.0.113.9', 'yine')$$, '23505', null, 'not twice');
select throws_ok($$select public.hq_security_block('ip', 'unknown', 'yanlış')$$, '22023', null, 'only real addresses');
select throws_ok($$select public.hq_security_block('phone', '0532', 'yanlış')$$, '22023', null, 'only full numbers');
select lives_ok($$select public.hq_security_block('tenant', '00000000-0000-4000-a000-000000007801', 'kötüye kullanım', 1)$$, 'a firm is blocked');
select is(pg_temp.status(), 'locked', 'and locked');
select throws_ok($$select public.hq_set_tenant_status('00000000-0000-4000-a000-000000007801', 'active', 'aç')$$, '22023', null, 'HQ lifts the block, not the lock');

reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.move('active');
select is(pg_temp.status(), 'locked', 'a subscription change does not open it');
select is(private.locked_since('00000000-0000-4000-a000-000000007801'), null, 'no countdown to anonymization');
select is((select count(*)::int from public.security_blocklist() where value = '203.0.113.9'), 1, 'the BFF sees the address');

update private.security_blocks set until = now() - interval '1 minute' where value = '00000000-0000-4000-a000-000000007801';
select private.security_housekeeping();
select is(pg_temp.status(), 'active', 'an ended block gives the firm its status back');

-- Cancelled while blocked: lifting leaves it locked, with a fresh 30 days.
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, billing_interval, seats, status, polar_modified_at)
  values ('00000000-0000-4000-a000-000000007801', 'sec-sub-78', 'month', 5, 'active', now());
set local role authenticated;
select pg_temp.as_user('a0', 'aal2');
select lives_ok($$select public.hq_security_block('tenant', '00000000-0000-4000-a000-000000007801', 'ikinci engel')$$, 'blocked again');
reset role;
select set_config('request.jwt.claims', '', true);
update public.tenant_subscriptions set status = 'canceled' where polar_subscription_id = 'sec-sub-78';
select private.lift_security_block(pg_temp.block_id('tenant'), null);
select is(pg_temp.status(), 'locked', 'a cancelled subscription stays locked after the lift');
select ok((select count(*) = 1 from public.tenant_lifecycle_events where tenant_id = '00000000-0000-4000-a000-000000007801'
  and from_status = 'locked' and to_status = 'locked'), 'and the countdown starts over');

update private.security_thresholds set hits = 3, minutes = 10, alerted_at = null, enabled = (kind = 'login_failed');
select is((select jsonb_array_length(public.record_security_events(
  '[{"kind":"login_failed","ip":"203.0.113.9","path":"/v1/auth/login","hits":2}]') -> 'alerts')), 0, 'below the threshold');
select ok((select r -> 'emails' ? 'sec-hq@example.invalid' and jsonb_array_length(r -> 'alerts') = 1 from public.record_security_events(
  '[{"kind":"login_failed","ip":"203.0.113.9","path":"/v1/auth/login","hits":2},{"kind":"blocked","ip":"unknown","hits":1}]') r), 'over it, security staff are told');
select is((select jsonb_array_length(public.record_security_events(
  '[{"kind":"login_failed","ip":"203.0.113.9","path":"/v1/auth/login","hits":9}]') -> 'alerts')), 0, 'once an hour');

set local role authenticated;
select pg_temp.as_user('a0', 'aal2');
select ok((public.hq_security() -> 'totals' ->> 'login_failed')::int >= 13, 'counts add up');
select lives_ok($$select public.hq_security_unblock(pg_temp.block_id('ip'))$$, 'a block is lifted by hand');
select throws_ok('select public.security_blocklist()', '42501', null, 'the BFF list is not for people');
select pg_temp.as_user('a0', 'aal1');
select throws_ok('select public.hq_security()', '42501', null, 'HQ needs the second factor');

select * from finish();
rollback;
