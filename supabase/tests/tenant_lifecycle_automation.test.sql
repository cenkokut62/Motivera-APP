-- Lifecycle automation: expired trials lock, 30-day locks move to the anonymization queue, reminders
-- are handed out once, and the owner keeps sign-in while anonymization_ready.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000007a0', 'life-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000007b0', 'life-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000007c0', 'life-owner-c@example.invalid');
select create_tenant_with_owner('Anadolu Gıda', 'life-test-a', '00000000-0000-4000-a000-0000000007a0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'life-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'life-test-a';
select create_tenant_with_owner('Bursa Makine', 'life-test-b', '00000000-0000-4000-a000-0000000007b0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'life-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'life-test-b';
select create_tenant_with_owner('Çukurova Tarım', 'life-test-c', '00000000-0000-4000-a000-0000000007c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'life-test-c';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'life-test-c';

-- a: trial ended an hour ago. b: locked 31 days ago. c: trial with 7.5 days left (day 7 of 14).
update public.tenants set trial_ends_at = now() - interval '1 hour' where slug = 'life-test-a';
update public.tenants set status = 'locked' where slug = 'life-test-b';
insert into public.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, created_at)
select id, 'trial', 'locked', 'Deneme süresi doldu', now() - interval '31 days' from public.tenants where slug = 'life-test-b';
update public.tenants set trial_ends_at = now() + interval '7 days 12 hours' where slug = 'life-test-c';

select ok(exists (select 1 from cron.job where jobname = 'tenant-lifecycle'), 'lifecycle job is scheduled');

select private.run_tenant_lifecycle();
select results_eq($$select status::text from public.tenants where slug = 'life-test-a'$$, $$values ('locked')$$,
  'expired trial is locked');
select results_eq($$select reason from public.tenant_lifecycle_events e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'life-test-a'$$, $$values ('Deneme süresi doldu')$$, 'the lock is in the history');
select results_eq($$select status::text from public.tenants where slug = 'life-test-b'$$,
  $$values ('anonymization_ready')$$, '30 days locked moves to the anonymization queue');

-- A Polar cancellation does not pull it back to locked.
insert into public.plans (name, monthly_price, yearly_price, polar_monthly_product_id, polar_yearly_product_id)
values ('Test Yaşam', 8900, 89000, 'life-prod-m', 'life-prod-y');
select apply_polar_subscription((select id from public.tenants where slug = 'life-test-b'), 'life-sub',
  'life-prod-m', 5, 'canceled', null, false, now());
select results_eq($$select status::text from public.tenants where slug = 'life-test-b'$$,
  $$values ('anonymization_ready')$$, 'ended subscription keeps anonymization_ready');

select results_eq(
  $$select slug, kind, day from claim_tenant_notices() where slug like 'life-test-%' order by slug$$,
  $$values ('life-test-a'::text, 'locked'::text, 1), ('life-test-c', 'trial', 7)$$,
  'due reminders: locked day 1, trial day 7');
select is_empty($$select 1 from claim_tenant_notices() where slug like 'life-test-%'$$,
  'each reminder is handed out once');
select release_tenant_notice(n.tenant_id, n.kind, n.ref, n.day)
from private.tenant_notices n join public.tenants t on t.id = n.tenant_id where t.slug = 'life-test-c';
select results_eq($$select day from claim_tenant_notices() where slug = 'life-test-c'$$, $$values (7)$$,
  'a released reminder is handed out again');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000007b0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select tenant_name from panel_access('life-test-b')$$, $$values ('Bursa Makine')$$,
  'owner still signs in while anonymization_ready');
select is_empty($$select 1 from my_permissions((select id from public.tenants where slug = 'life-test-b'))
  where my_permissions <> 'panel.access'$$, 'and gets nothing but panel access');
select throws_ok($$select * from claim_tenant_notices()$$, '42501', null, 'only the BFF claims reminders');
select throws_ok($$select private.run_tenant_lifecycle()$$, '42501', null, 'clients cannot run the job');

select * from finish();
rollback;
