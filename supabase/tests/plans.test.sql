-- Packages: everyone signed in reads active packages, only hq.plans.manage sees archived ones,
-- and no client writes (the BFF does, after syncing Polar).
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000005a0', 'plans-admin@example.invalid'),
  ('00000000-0000-4000-a000-0000000005c0', 'plans-owner@example.invalid');
select create_tenant_with_owner('Toros Gıda', 'plans-test-a', '00000000-0000-4000-a000-0000000005c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'plans-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'plans-test-a';
select add_hq_staff('00000000-0000-4000-a000-0000000005a0',
  array[(select id from public.hq_roles where name = 'Yönetici')], null);

insert into public.plans (name, monthly_price, yearly_price, is_active) values
  ('Test Başlangıç', 4900, 49000, true),
  ('Test Eski', 3900, 39000, false);

select ok(exists (select 1 from public.hq_role_permissions rp join public.hq_roles r on r.id = rp.role_id
  where r.name = 'Yönetici' and rp.permission_key = 'hq.plans.manage'), 'Yönetici holds hq.plans.manage');

set local role authenticated;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000005c0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select name from public.plans where name like 'Test %' order by name$$,
  $$values ('Test Başlangıç')$$, 'tenant user sees only active packages');
select throws_ok($$insert into public.plans (name, monthly_price, yearly_price) values ('Sahte', 1, 1)$$,
  '42501', null, 'clients cannot create packages');
select throws_ok($$update public.plans set monthly_price = 1 where name = 'Test Başlangıç'$$,
  '42501', null, 'clients cannot change prices');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000005a0","role":"authenticated","aal":"aal2"}', true);
select results_eq($$select count(*)::int from public.plans where name like 'Test %'$$, $$values (2)$$,
  'hq.plans.manage sees archived packages');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000005a0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select count(*)::int from public.plans where name like 'Test %'$$, $$values (1)$$,
  'without 2FA HQ sees only active packages');

select * from finish();
rollback;
