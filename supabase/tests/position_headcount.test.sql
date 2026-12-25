-- Position headcount: optional, bounded, editable only with org.edit inside the tenant.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000009a0', 'hc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000009b0', 'hc-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000009c0', 'hc-member-a@example.invalid');
select create_tenant_with_owner('Aydın Tarım', 'hc-test-a', '00000000-0000-4000-a000-0000000009a0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'hc-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'hc-test-a';
select create_tenant_with_owner('Bodrum Turizm', 'hc-test-b', '00000000-0000-4000-a000-0000000009b0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'hc-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'hc-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000009c0' from public.tenants where slug = 'hc-test-a';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000009a0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select o.id, 'Saha Satış' from public.organizations o join public.tenants t on t.id = o.tenant_id
where t.slug = 'hc-test-a';
insert into public.positions (department_id, name)
select id, 'Saha Satış Uzmanı' from public.departments where name = 'Saha Satış';

select is((select headcount from public.positions where name = 'Saha Satış Uzmanı'
    and tenant_id = (select id from public.tenants where slug = 'hc-test-a')), null,
  'headcount is optional (no limit)');
update public.positions set headcount = 20 where name = 'Saha Satış Uzmanı';
select is((select headcount from public.positions where name = 'Saha Satış Uzmanı'
    and tenant_id = (select id from public.tenants where slug = 'hc-test-a')), 20,
  'org.edit sets the headcount');
select throws_ok($$update public.positions set headcount = 0 where name = 'Saha Satış Uzmanı'$$,
  '23514', null, 'headcount is at least 1');

-- Member without org.edit and another tenant's owner change nothing.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000009c0","role":"authenticated","aal":"aal1"}', true);
update public.positions set headcount = 5 where name = 'Saha Satış Uzmanı';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000009b0","role":"authenticated","aal":"aal1"}', true);
update public.positions set headcount = 7 where name = 'Saha Satış Uzmanı';
select is_empty($$select 1 from public.positions where name = 'Saha Satış Uzmanı'$$,
  'other tenant does not see the position');
reset role;
select is((select headcount from public.positions where name = 'Saha Satış Uzmanı'
    and tenant_id = (select id from public.tenants where slug = 'hc-test-a')), 20,
  'member without org.edit and other tenant cannot change it');
select ok(not has_column_privilege('anon', 'public.positions', 'headcount', 'UPDATE'),
  'anon cannot update headcount');

select * from finish();
rollback;
