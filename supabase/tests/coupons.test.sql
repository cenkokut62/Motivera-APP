-- Discount coupons: who defines, gives and sees them, one per firm, and that each is spent once. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000078a0', 'cp-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000078c1', 'cp-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000078c2', 'cp-hq-billing@example.invalid'),
  ('00000000-0000-4000-a000-0000000078c3', 'cp-hq-plans@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'cp-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000078c1', 'Test izleme'), ('20000000-0000-4000-a000-0000000078c2', 'Test ödeme'),
  ('20000000-0000-4000-a000-0000000078c3', 'Test paket');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000078c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000078c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000078c2', 'hq.billing.manage'),
  ('20000000-0000-4000-a000-0000000078c3', 'hq.plans.manage');
insert into public.hq_role_assignments (user_id, role_id) select ('00000000-0000-4000-a000-0000000078' || c)::uuid,
  ('20000000-0000-4000-a000-0000000078' || c)::uuid from unnest(array['c1', 'c2', 'c3']) c;

select create_tenant_with_owner('Kupon A', 'cp-a', '00000000-0000-4000-a000-0000000078a0');
select create_tenant_with_owner('Kupon B', 'cp-b', '00000000-0000-4000-a000-0000000078a0');
insert into public.plans (id, name, monthly_price, yearly_price, min_seats, features, polar_monthly_product_id, polar_yearly_product_id)
values ('30000000-0000-4000-a000-000000000781', 'Kupon paketi', 5000, 50000, 1, '{flows}', 'cp-m', 'cp-y');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000078' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.cid(name text) returns uuid language sql security definer as $$ select id from private.coupons where coupons.name = $1 $$;
create function pg_temp.give(slug text, coupon text, sub text default null) returns void language sql as $$
  select public.hq_set_coupon(pg_temp.tid(slug), pg_temp.cid(coupon), 'Yıl sonu anlaşması', sub)
$$;
create function pg_temp.state(slug text) returns text language sql security definer as $$
  select c.name || ' ' || c.state from private.tenant_coupon(pg_temp.tid(slug)) c
$$;
create function pg_temp.checkout(slug text, i text) returns text language sql security definer as $$ select public.checkout_coupon(pg_temp.tid(slug), i) $$;
create function pg_temp.used(slug text, sub text, d text) returns boolean language sql security definer as $$ select public.coupon_used(pg_temp.tid(slug), sub, d) $$;
create function pg_temp.polar(slug text, sub text, status text, product text default 'cp-m') returns boolean language sql security definer as $$
  select public.apply_polar_subscription(pg_temp.tid(slug), sub, product, 5, status, now() + interval '20 days', false, clock_timestamp())
$$;
create function pg_temp.pay(slug text, days int) returns void language sql as $$
  select public.hq_record_transfer(pg_temp.tid(slug), '30000000-0000-4000-a000-000000000781', 5, 'month', d.f, d.f + days, 20000,
    (now() at time zone 'Europe/Istanbul')::date, null)
  from (select (public.hq_tenant_billing(pg_temp.tid(slug)) ->> 'next_from')::date) d (f)
$$;
create function pg_temp.void(slug text) returns void language sql as $$
  select public.hq_void_transfer((public.hq_tenant_billing(pg_temp.tid(slug)) #>> '{payments,0,id}')::uuid, 'Yanlış girildi')
$$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select 1 from private.coupons$$, '42501', null, 'a firm reads no coupon');
select throws_ok($$select 1 from private.tenant_coupons$$, '42501', null, 'nor who has one');
select throws_ok($$select public.hq_coupons()$$, '42501', null, 'nor through HQ''s list');
select throws_ok($$select public.hq_tenant_coupon(pg_temp.tid('cp-a'))$$, '42501', null, 'nor through the firm page');
select throws_ok($$select public.checkout_coupon(pg_temp.tid('cp-a'), 'month')$$, '42501', null, 'the server''s functions are not for clients');

select pg_temp.as_user('c2');
select throws_ok($$select public.hq_create_coupon('Olmaz', 20, 'once', null, 'd0')$$, '42501', null, 'billing defines no coupon');
select pg_temp.as_user('c3');
select lives_ok($$select public.hq_create_coupon('Tek', 20, 'once', null, 'd1')$$, 'plans.manage defines one');
select public.hq_create_coupon('Üç ay', 25, 'months', 3, 'd3'), public.hq_create_coupon('Yıllık', 10, 'months', 12, 'd12'),
  public.hq_create_coupon('Süresiz', 5, 'forever', null, 'df'), public.hq_create_coupon('Eski', 5, 'once', null, 'dx');
select throws_ok($$select public.hq_create_coupon(' tek ', 20, 'once', null, 'd9')$$, '23505', null, 'a name is taken once');
select throws_ok($$select public.hq_create_coupon('Bedava', 100, 'once', null, 'd9')$$, '23514', null, 'never the whole price');
select throws_ok($$select public.hq_create_coupon('Aysız', 10, 'months', null, 'd9')$$, '23514', null, 'months need a number');
select public.hq_archive_coupon(pg_temp.cid('Eski'), false);
select throws_ok($$select pg_temp.give('cp-a', 'Tek')$$, '42501', null, 'plans.manage gives none');
select pg_temp.as_user('c1');
select throws_ok($$select pg_temp.give('cp-a', 'Tek')$$, '42501', null, 'nor does somebody who only views');

select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.give('cp-a', 'Eski')$$, '22023', null, 'an archived coupon is not given');
select throws_ok($$select public.hq_set_coupon(pg_temp.tid('cp-a'), pg_temp.cid('Tek'), ' ', null)$$, '22023', null, 'a reason is needed');
select throws_ok($$select public.hq_set_coupon(pg_temp.tid('cp-a'), null, 'Gerek kalmadı', null)$$, 'P0002', null, 'nothing to take away');
select throws_ok($$select pg_temp.give('cp-a', 'Tek', 's1')$$, '55000', null, 'a card subscription that is not there');
select pg_temp.give('cp-a', 'Tek');
select pg_temp.give('cp-a', 'Üç ay');
select is(pg_temp.state('cp-a'), 'Üç ay waiting', 'a new coupon takes the place of the old one');
select is(public.hq_tenant_coupon(pg_temp.tid('cp-a')) ->> 'reason', 'Yıl sonu anlaşması', 'HQ sees why');
select pg_temp.as_user('a0');
select is(public.my_coupon(pg_temp.tid('cp-a')) ->> 'percent', '25', 'the owner sees the percentage');
select ok(not public.my_coupon(pg_temp.tid('cp-a')) ? 'reason', 'and never the reason');
select pg_temp.as_user('c1');
select is(public.my_coupon(pg_temp.tid('cp-a')), null, 'nobody else reads it that way');

-- Card.
select is(pg_temp.checkout('cp-a', 'month'), 'd3', 'a monthly checkout carries it');
select is(pg_temp.checkout('cp-a', 'year'), null, 'three months do not discount a whole year');
select pg_temp.polar('cp-a', 's1', 'active');
select is(pg_temp.state('cp-a'), 'Üç ay missed', 'a card subscription without it shows');
select ok(not pg_temp.used('cp-a', 's1', 'other'), 'another discount does not spend it');
select ok(pg_temp.used('cp-a', 's1', 'd3'), 'its own does');
select is(pg_temp.state('cp-a'), 'Üç ay card', 'then it is in use');
select pg_temp.polar('cp-a', 's1', 'canceled');
select is(pg_temp.state('cp-a') || coalesce(pg_temp.checkout('cp-a', 'month'), ''), null, 'it ends with the subscription');
select pg_temp.polar('cp-a', 's2', 'active', 'cp-y');
select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.give('cp-a', 'Üç ay', 's2')$$, '22023', null, 'a yearly subscription takes no three months');
select pg_temp.give('cp-a', 'Tek', 's2');
select is(pg_temp.state('cp-a'), 'Tek card', 'a running subscription gets it for its next payment');
select lives_ok($$select public.hq_set_coupon(pg_temp.tid('cp-a'), null, 'Yanlış verildi', 's2')$$, 'and loses it');

-- Transfer.
select pg_temp.give('cp-b', 'Tek');
select pg_temp.pay('cp-b', 29);
select is(pg_temp.state('cp-b'), null, 'one transfer spends a single use');
select pg_temp.void('cp-b');
select is(pg_temp.state('cp-b'), 'Tek waiting', 'a payment taken back returns it');
select pg_temp.give('cp-b', 'Üç ay');
select pg_temp.pay('cp-b', 29);
select is(pg_temp.state('cp-b') || coalesce(pg_temp.checkout('cp-b', 'month'), ''), 'Üç ay transfer', 'months go on, but not to the card');
select pg_temp.pay('cp-b', 70);
select is(pg_temp.state('cp-b'), null, 'until they are over');
select pg_temp.give('cp-b', 'Süresiz');
select pg_temp.pay('cp-b', 29);
select is(pg_temp.checkout('cp-b', 'year'), 'df', 'one without an end moves to the card');
select pg_temp.as_user('c3');
select is((select x ->> 'firms' from jsonb_array_elements(public.hq_coupons()) x where x ->> 'name' = 'Tek'), '2', 'the list counts the firms');

select * from finish();
rollback;
