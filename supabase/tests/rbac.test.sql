-- RBAC core: permission checks, grant rule, owner protection, tenant lock, HQ 2FA, isolation.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

-- Users: owner A, HR user A, plain member A, owner B, HQ staff.
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000000a0', 'rbac-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000000a1', 'rbac-hr-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000000a2', 'rbac-plain-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000000b0', 'rbac-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000000c0', 'rbac-hq@example.invalid');

select create_tenant_with_owner('A Holding', 'rbac-a', '00000000-0000-4000-a000-0000000000a0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'rbac-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'rbac-a';
-- B with a fixed id so tests can target it directly.
insert into public.tenants (id, name, slug, owner_user_id)
values ('10000000-0000-4000-a000-0000000000b0', 'B Lojistik', 'rbac-b', '00000000-0000-4000-a000-0000000000b0');
insert into public.tenant_members (tenant_id, user_id)
values ('10000000-0000-4000-a000-0000000000b0', '00000000-0000-4000-a000-0000000000b0');
select private.seed_tenant_roles('10000000-0000-4000-a000-0000000000b0');

insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id
from public.tenants t
cross join (values ('00000000-0000-4000-a000-0000000000a1'::uuid), ('00000000-0000-4000-a000-0000000000a2'::uuid)) as u (id)
where t.slug = 'rbac-a';

-- HR user gets the seeded "İK" role.
insert into public.role_assignments (tenant_id, user_id, role_id)
select r.tenant_id, '00000000-0000-4000-a000-0000000000a1', r.id
from public.roles r join public.tenants t on t.id = r.tenant_id
where t.slug = 'rbac-a' and r.name = 'İK';

-- A role broader than HR (settings.edit), created by the owner side.
insert into public.roles (tenant_id, name)
select id, 'Ayarlar' from public.tenants where slug = 'rbac-a';
insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, 'settings.edit'
from public.roles r join public.tenants t on t.id = r.tenant_id
where t.slug = 'rbac-a' and r.name = 'Ayarlar';

insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000000c0');
-- HQ reads tenants through hq.tenants.view (PR 1.4), so the staff member needs a role holding it.
insert into public.hq_role_assignments (user_id, role_id)
select '00000000-0000-4000-a000-0000000000c0', id from public.hq_roles where name = 'Yönetici';

-- 1-3: setup rules (as postgres)
select results_eq(
  $$select count(*)::int from public.roles r join public.tenants t on t.id = r.tenant_id
    where t.slug = 'rbac-a' and r.name = 'Firma Sahibi'$$,
  $$values (1)$$,
  'tenant creation gives the owner the Firma Sahibi role'
);
select throws_ok(
  $$select create_tenant_with_owner('Sahte', 'kayit', '00000000-0000-4000-a000-0000000000b0')$$,
  '23514', null, 'reserved slug is rejected by the DB'
);
select throws_ok(
  $$delete from public.tenant_members
    where user_id = '00000000-0000-4000-a000-0000000000a0'$$,
  'P0001', null, 'owner membership cannot be removed'
);

-- 4-16: act as HR user A
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

select ok(private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'roles.create'),
  'HR holds roles.create in A');
select ok(not private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'settings.edit'),
  'HR lacks settings.edit in A');
select is_empty(
  $$select 1 from public.tenants where slug = 'rbac-b'$$,
  'HR cannot see tenant B'
);
select is_empty(
  $$select 1 from public.roles r where r.name = 'İK'
    and r.tenant_id not in (select tenant_id from public.tenant_members
                            where user_id = '00000000-0000-4000-a000-0000000000a1')$$,
  'HR cannot read roles of other tenants'
);
select results_eq(
  $$select count(*)::int from public.roles$$,
  $$values (6)$$,
  'HR reads all six roles of A (Firma Sahibi, four fixtures, Ayarlar)'
);
select lives_ok(
  $$insert into public.roles (tenant_id, name)
    select id, 'Bordro' from public.tenants where slug = 'rbac-a'$$,
  'HR creates a role in A'
);
select throws_ok(
  $$insert into public.roles (tenant_id, name) values ('10000000-0000-4000-a000-0000000000b0', 'Sızma')$$,
  '42501', null, 'HR cannot create a role in tenant B'
);
select throws_ok(
  $$insert into public.role_permissions (role_id, tenant_id, permission_key)
    select id, tenant_id, 'settings.edit' from public.roles where name = 'Bordro'$$,
  '42501', null, 'HR cannot add a permission it does not hold'
);
select lives_ok(
  $$insert into public.role_permissions (role_id, tenant_id, permission_key)
    select id, tenant_id, 'members.view' from public.roles where name = 'Bordro'$$,
  'HR adds a permission it holds'
);
select lives_ok(
  $$insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
    select tenant_id, '00000000-0000-4000-a000-0000000000a2', id, '00000000-0000-4000-a000-0000000000a1'
    from public.roles where name = 'Bordro'$$,
  'HR assigns a role within its own permissions'
);
select throws_ok(
  $$insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
    select tenant_id, '00000000-0000-4000-a000-0000000000a2', id, '00000000-0000-4000-a000-0000000000a1'
    from public.roles where name = 'Ayarlar'$$,
  '42501', null, 'HR cannot assign a role broader than its own'
);
select is_empty(
  $$update public.tenants set name = 'Yeni Ad' where slug = 'rbac-a' returning id$$,
  'HR cannot rename the tenant without settings.edit'
);
select throws_ok(
  $$update public.tenants set status = 'active' where slug = 'rbac-a'$$,
  '42501', null, 'tenant status is not writable from the client'
);
select is_empty(
  $$select 1 from public.audit_log$$,
  'HR cannot read the audit log without audit.view'
);

-- 17-18: act as plain member A (holds only "Bordro": members.view)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a2","role":"authenticated","aal":"aal1"}', true);
select ok(not private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'panel.access'),
  'plain member has no panel access');
select results_eq(
  $$select name from public.roles$$,
  $$values ('Bordro')$$,
  'plain member sees only its own role'
);

-- 19-20: act as owner A
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a0","role":"authenticated","aal":"aal1"}', true);
select ok(private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'settings.edit'),
  'owner holds every permission');
select isnt_empty(
  $$select 1 from public.audit_log where table_name = 'role_assignments'$$,
  'owner reads the audit trail of role changes'
);

-- 21-23: lock tenant A
reset role;
update public.tenants set status = 'locked' where slug = 'rbac-a';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select ok(not private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'roles.view'),
  'locked tenant: members lose every permission');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000a0","role":"authenticated","aal":"aal1"}', true);
select ok(private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'panel.access'),
  'locked tenant: owner keeps panel access');
select ok(not private.has_permission((select id from public.tenants where slug = 'rbac-a'), 'roles.view'),
  'locked tenant: owner loses other permissions');

-- 24-25: HQ needs aal2
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000c0","role":"authenticated","aal":"aal1"}', true);
select is_empty(
  $$select 1 from public.tenants where slug in ('rbac-a', 'rbac-b')$$,
  'HQ without 2FA sees no tenants'
);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000c0","role":"authenticated","aal":"aal2"}', true);
select results_eq(
  $$select count(*)::int from public.tenants where slug in ('rbac-a', 'rbac-b')$$,
  $$values (2)$$,
  'HQ with 2FA sees all tenants'
);

-- 26: anon
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select 1 from public.roles$$,
  '42501', null, 'anon cannot read roles'
);

-- 27-28: deleting a tenant still cascades past the owner guard, audit keeps the trail
reset role;
select lives_ok(
  $$delete from public.tenants where slug = 'rbac-b'$$,
  'tenant delete cascades past the owner membership guard'
);
select is_empty(
  $$select 1 from public.roles r where not exists (select 1 from public.tenants t where t.id = r.tenant_id)$$,
  'no orphan roles after tenant delete'
);

select * from finish();
rollback;
