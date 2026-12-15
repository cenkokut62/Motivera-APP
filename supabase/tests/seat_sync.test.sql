-- Seat sync (doc §15): seat_drift lists subscriptions whose seat count differs from the active staff
-- (cards not left, at least the plan minimum), skips canceling ones, and only service_role calls it.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000da0', 'ss-owner-a@example.invalid', '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000000db0', 'ss-owner-b@example.invalid', '{"full_name":"Murat Koç"}');
select create_tenant_signup('00000000-0000-4000-a000-000000000da0', 'Aydın Lojistik', 'ss-test-a',
  '+905321119611', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000db0', 'Koç Yapı', 'ss-test-b',
  '+905321119612', 'koc.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);

-- A: 5 seats bought, 1 active card (the owner). B: canceling at period end.
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, billing_interval, seats, status,
  cancel_at_period_end, polar_modified_at)
select id, 'ss-sub-' || slug, 'month', 5, 'active', slug = 'ss-test-b', now()
from public.tenants where slug in ('ss-test-a', 'ss-test-b');

select ok(not has_function_privilege('authenticated', 'public.seat_drift()', 'execute')
  and not has_function_privilege('anon', 'public.seat_drift()', 'execute'),
  'clients cannot call seat_drift');
select ok(has_function_privilege('service_role', 'public.seat_drift()', 'execute'), 'the BFF can');
select is((select seats from public.seat_drift() where polar_subscription_id = 'ss-sub-ss-test-a'), 1,
  'drift: 5 seats paid, 1 active card');
select ok(not exists (select 1 from public.seat_drift() where polar_subscription_id = 'ss-sub-ss-test-b'),
  'a canceling subscription is left alone');

insert into public.plans (name, monthly_price, yearly_price, min_seats) values ('SS Test Paketi', 9900, 99000, 10);
update public.tenant_subscriptions set plan_id = (select id from public.plans where name = 'SS Test Paketi')
where polar_subscription_id = 'ss-sub-ss-test-a';
select is((select seats from public.seat_drift() where polar_subscription_id = 'ss-sub-ss-test-a'), 10,
  'never below the plan minimum');

select * from finish();
rollback;
