-- HQ tenants: who sees tenants and lifecycle history, and who may change a tenant's status.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

-- admin (a0, "Yönetici"), viewer (b0, hq.tenants.view), staff-only (e0, hq.staff.view), tenant owner (c0)
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000004a0', 'hqt-admin@example.invalid'),
  ('00000000-0000-4000-a000-0000000004b0', 'hqt-viewer@example.invalid'),
  ('00000000-0000-4000-a000-0000000004c0', 'hqt-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000004e0', 'hqt-staff@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'hqt-test-a', '00000000-0000-4000-a000-0000000004c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'hqt-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'hqt-test-a';

insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000004b0', 'Firma izleme'),
  ('20000000-0000-4000-a000-0000000004e0', 'Ekip izleme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000004b0', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000004e0', 'hq.staff.view');
select add_hq_staff('00000000-0000-4000-a000-0000000004a0',
  array[(select id from public.hq_roles where name = 'Yönetici')], null);
select add_hq_staff('00000000-0000-4000-a000-0000000004b0', array['20000000-0000-4000-a000-0000000004b0'::uuid], null);
select add_hq_staff('00000000-0000-4000-a000-0000000004e0', array['20000000-0000-4000-a000-0000000004e0'::uuid], null);

select ok(exists (select 1 from public.hq_role_permissions rp join public.hq_roles r on r.id = rp.role_id
  where r.name = 'Yönetici' and rp.permission_key = 'hq.tenants.manage'), 'Yönetici holds hq.tenants.manage');

set local role authenticated;

-- viewer: reads, cannot change
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000004b0","role":"authenticated","aal":"aal2"}', true);
select results_eq($$select count(*)::int from public.tenants where slug = 'hqt-test-a'$$, $$values (1)$$,
  'hq.tenants.view lists tenants');
select results_eq($$select count(*)::int from public.tenant_members tm join public.tenants t on t.id = tm.tenant_id
  where t.slug = 'hqt-test-a'$$, $$values (1)$$, 'hq.tenants.view sees memberships');
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'locked', 'Ödeme gecikti')$$, '42501', null, 'viewer cannot change status');

-- HQ staff without hq.tenants.view
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000004e0","role":"authenticated","aal":"aal2"}', true);
select is_empty($$select 1 from public.tenants where slug = 'hqt-test-a'$$, 'no tenants without hq.tenants.view');

-- admin without 2FA
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000004a0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'locked', 'Ödeme gecikti')$$, '42501', null, 'no status change without 2FA');

-- admin with 2FA
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000004a0","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'locked', 'Ödeme gecikti')$$, 'admin locks the tenant');
select results_eq($$select status::text from public.tenants where slug = 'hqt-test-a'$$, $$values ('locked')$$,
  'tenant is locked');
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'locked', 'Tekrar')$$, '22023', null, 'locking a locked tenant fails');
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'active', ' a ')$$, '23514', null, 'a reason is required');
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'trial', 'Görüşme sürüyor', now() - interval '1 day')$$, '22023', null, 'trial end must be in the future');
select lives_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'trial', 'Görüşme sürüyor', now() + interval '7 days')$$, 'admin extends the trial');
select lives_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'active', 'Havale alındı')$$, 'admin activates the tenant');
select results_eq(
  $$select string_agg(e.from_status || '>' || e.to_status, ',' order by e.id) from public.tenant_lifecycle_events e
    join public.tenants t on t.id = e.tenant_id where t.slug = 'hqt-test-a'$$,
  $$values ('trial>locked,locked>trial,trial>active')$$, 'every change is in the history');

-- tenant owner: own tenant, no history, no status changes
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000004c0","role":"authenticated","aal":"aal2"}', true);
select is_empty($$select 1 from public.tenant_lifecycle_events$$, 'tenant user sees no lifecycle history');
select throws_ok($$select hq_set_tenant_status((select id from public.tenants where slug = 'hqt-test-a'),
  'active', 'Kendim açtım')$$, '42501', null, 'tenant user cannot change status');

select * from finish();
rollback;
