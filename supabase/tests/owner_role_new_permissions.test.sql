-- The owner role gets new permission keys (and has all existing ones). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000027a0', 'ow-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a1', 'ow-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a2', 'ow-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000027a3', 'ow-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000027b0', 'ow-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ow-test-a', '00000000-0000-4000-a000-0000000027a0');

select create_tenant_with_owner('Başka Firma', 'ow-test-b', '00000000-0000-4000-a000-0000000027b0');


select is((select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.tenant_id = (select id from public.tenants where slug = 'ow-test-a') and r.name = 'Firma Sahibi'),
  (select count(*)::int from public.permissions), 'the owner role holds every key');

insert into public.permissions (key, module) values ('employees.zz_test', 'employees');
select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.tenant_id = (select id from public.tenants where slug = 'ow-test-a') and rp.permission_key = 'employees.zz_test'),
  'a new key reaches the owner role');

insert into public.roles (tenant_id, name) select id, 'İK' from public.tenants where slug = 'ow-test-a';
insert into public.permissions (key, module) values ('employees.zz_test_b', 'employees');
select ok(not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.name = 'İK' and rp.permission_key = 'employees.zz_test_b'), 'other roles do not get it');

select is((select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.name = 'Firma Sahibi' and rp.permission_key = 'employees.zz_test_b'), (select count(*)::int from public.tenants where owner_user_id is not null),
  'every firm owner role got the second key');

select * from finish();
rollback;
