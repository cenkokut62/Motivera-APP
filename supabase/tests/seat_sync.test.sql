-- Seats follow the staff (doc §15): seat_drift only raises, yearly ones once a day; who reads seat_usage; a scheduled
-- smaller count; transfers cover the staff too. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000da0', 'ss-owner-a@example.invalid', '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000000db0', 'ss-owner-b@example.invalid', '{"full_name":"Murat Koç"}');
select create_tenant_signup('00000000-0000-4000-a000-000000000da0', 'Aydın Lojistik', 'ss-test-a',
  '+905321119611', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000db0', 'Koç Yapı', 'ss-test-b',
  '+905321119612', 'koc.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);
insert into public.plans (id, name, monthly_price, yearly_price, min_seats, polar_monthly_product_id, polar_yearly_product_id)
values ('30000000-0000-4000-a000-000000000da1', 'SS Test Paketi', 9900, 99000, 1, 'ss-m', 'ss-y');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.drift(h int default 3) returns int language sql as $$
  select seats from public.seat_drift(h) where polar_subscription_id = 'ss-sub-a' $$;

select ok(not has_function_privilege('authenticated', 'public.seat_drift(int)', 'execute')
  and not has_function_privilege('anon', 'public.seat_drift(int)', 'execute'), 'clients cannot call seat_drift');
select ok(has_function_privilege('service_role', 'public.seat_drift(int)', 'execute'), 'the BFF can');

select is(private.staff_count(pg_temp.tid('ss-test-a')), 1, 'the owner card is the only one');
insert into public.organizations (tenant_id, name) values (pg_temp.tid('ss-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select o.id, 'Depo' from public.organizations o where o.tenant_id = pg_temp.tid('ss-test-a') and o.name = 'Merkez';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-000000000da1', d.id, 'Depo sorumlusu' from public.departments d where d.tenant_id = pg_temp.tid('ss-test-a') and d.name = 'Depo';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, status, leave_date, leave_reason)
select '50000000-0000-4000-a000-000000000da1', 'SS-' || n, 'Deniz', 'Kara', '2026-01-05', 'indefinite',
  case when n = 4 then 'left' else 'active' end, case when n = 4 then date '2026-06-01' end, case when n = 4 then '03' end
from generate_series(1, 4) n;
select is(private.staff_count(pg_temp.tid('ss-test-a')), 4, 'people who left are not counted');

select ok(public.apply_polar_subscription(pg_temp.tid('ss-test-a'), 'ss-sub-a', 'ss-m', 6, 'active', now() + interval '9 days', false, now()),
  'an API without the new argument still works');
select is(pg_temp.drift(), null, 'seats bought for later hires stay');
update public.tenant_subscriptions set seats = 2 where polar_subscription_id = 'ss-sub-a';
select is(pg_temp.drift(), 4, 'more staff than seats: raised to the staff');
update public.tenant_subscriptions set billing_interval = 'year' where polar_subscription_id = 'ss-sub-a';
select is(pg_temp.drift(9), null, 'a yearly one waits');
select is(pg_temp.drift(10), 4, 'for its hour of the day');
update public.tenant_subscriptions set status = 'past_due' where polar_subscription_id = 'ss-sub-a';
select is(pg_temp.drift(10), null, 'and is not charged while a payment is open');
update public.tenant_subscriptions set status = 'active', cancel_at_period_end = true, billing_interval = 'month' where polar_subscription_id = 'ss-sub-a';
select is(pg_temp.drift(), null, 'an ending subscription is left alone');

select public.apply_polar_subscription(pg_temp.tid('ss-test-a'), 'ss-sub-a', 'ss-m', 6, 'active', now() + interval '9 days', false,
  clock_timestamp(), 4);
select is((select next_seats from public.tenant_subscriptions where polar_subscription_id = 'ss-sub-a'), 4, 'a scheduled smaller count is kept');
select public.apply_polar_subscription(pg_temp.tid('ss-test-a'), 'ss-sub-a', 'ss-m', 4, 'active', now() + interval '39 days', false,
  clock_timestamp());
select is((select seats || ':' || coalesce(next_seats::text, '-') from public.tenant_subscriptions where polar_subscription_id = 'ss-sub-a'),
  '4:-', 'and cleared when it started');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal2"}', true);
select is(public.seat_usage(pg_temp.tid('ss-test-a')), '{"staff": 4, "seats": 4, "interval": "month", "grows": true}'::jsonb,
  'the owner reads staff and seats');
select is(public.seat_usage(pg_temp.tid('ss-test-b')), null, 'not those of another firm');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-000000000db0","role":"authenticated","aal":"aal2"}', true);
select is(public.seat_usage(pg_temp.tid('ss-test-b')), '{"staff": 1, "seats": null, "interval": null, "grows": false}'::jsonb,
  'a trial firm has no seats yet');
select is(public.seat_usage(pg_temp.tid('ss-test-a')), null, 'and reads no other firm');
select throws_ok($$select private.staff_count(pg_temp.tid('ss-test-a'))$$, '42501', null, 'the plain count is not for clients');

select * from finish();
rollback;
