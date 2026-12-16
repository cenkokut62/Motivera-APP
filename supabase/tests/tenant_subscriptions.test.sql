-- Subscriptions: webhook updates move the tenant's status, stale events are ignored, and only the
-- owner (and HQ) read the subscription.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000006c0', 'sub-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000006d0', 'sub-member@example.invalid');
select create_tenant_with_owner('Marmara Lojistik', 'sub-test-a', '00000000-0000-4000-a000-0000000006c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'sub-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'sub-test-a';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000006d0' from public.tenants where slug = 'sub-test-a';
insert into public.plans (name, monthly_price, yearly_price, polar_monthly_product_id, polar_yearly_product_id)
values ('Test Profesyonel', 8900, 89000, 'test-prod-m', 'test-prod-y');

select ok(apply_polar_subscription((select id from public.tenants where slug = 'sub-test-a'), 'test-sub-1',
  'test-prod-y', 12, 'active', now() + interval '1 year', false, now() - interval '5 minutes'), 'active subscription applied');
select results_eq($$select status::text from public.tenants where slug = 'sub-test-a'$$, $$values ('active')$$,
  'active subscription activates the tenant');
select results_eq($$select billing_interval, seats from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
  where t.slug = 'sub-test-a'$$, $$values ('year', 12)$$, 'interval comes from the product, seats are kept');

select ok(not apply_polar_subscription((select id from public.tenants where slug = 'sub-test-a'), 'test-sub-1',
  'test-prod-y', 12, 'canceled', null, false, now() - interval '10 minutes'), 'older event is ignored');
select results_eq($$select status::text from public.tenants where slug = 'sub-test-a'$$, $$values ('active')$$,
  'ignored event changes nothing');

-- HQ lock survives a seat update of the same active subscription.
update public.tenants set status = 'locked' where slug = 'sub-test-a';
select apply_polar_subscription((select id from public.tenants where slug = 'sub-test-a'), 'test-sub-1',
  'test-prod-y', 15, 'active', now() + interval '1 year', false, now() - interval '4 minutes');
select results_eq($$select status::text from public.tenants where slug = 'sub-test-a'$$, $$values ('locked')$$,
  'seat update keeps an HQ lock');
update public.tenants set status = 'active' where slug = 'sub-test-a';

select apply_polar_subscription((select id from public.tenants where slug = 'sub-test-a'), 'test-sub-1',
  'test-prod-y', 15, 'canceled', null, false, now() - interval '3 minutes');
select results_eq($$select status::text from public.tenants where slug = 'sub-test-a'$$, $$values ('locked')$$,
  'ended subscription locks the tenant');
select results_eq($$select reason from public.tenant_lifecycle_events e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'sub-test-a' order by e.id desc limit 1$$, $$values ('Polar aboneliği: canceled')$$,
  'the change is in the lifecycle history');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000006c0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select count(*)::int from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
  where t.slug = 'sub-test-a'$$, $$values (1)$$, 'owner reads the subscription');
select throws_ok($$select apply_polar_subscription(null, 'x', 'x', 1, 'active', null, false, now())$$,
  '42501', null, 'only the BFF applies subscriptions');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000006d0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select 1 from public.tenant_subscriptions$$, 'other members do not see the subscription');

select * from finish();
rollback;
