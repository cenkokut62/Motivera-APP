-- Firm API keys: shown once, hashed, scoped, revocable; the key alone decides the firm.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000052a0', 'fa-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000052a1', 'fa-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000052a2', 'fa-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000052a3', 'fa-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000052b0', 'fa-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'fa-test-a', '00000000-0000-4000-a000-0000000052a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'fa-test-a' and u.email in ('fa-gm@example.invalid', 'fa-mgr@example.invalid', 'fa-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'fa-test-b', '00000000-0000-4000-a000-0000000052b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('fa-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('fa-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('fa-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000052a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('fa-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000052a2', (select id from public.departments where tenant_id = pg_temp.tid('fa-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000052a1'),
  ('50000000-0000-4000-a000-0000000052a3', (select id from public.departments where tenant_id = pg_temp.tid('fa-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000052a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000052a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000052a1'),
  ('50000000-0000-4000-a000-0000000052a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000052a2'),
  ('50000000-0000-4000-a000-0000000052a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000052a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('fa-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);


set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a3');
select throws_ok($$select public.create_api_key(current_setting('motivera.tenant')::uuid, 'X', array['employees'])$$, '42501', null, 'staff cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a0');
reset role;
insert into public.roles (id, tenant_id, name) values ('70000000-0000-4000-a000-0000000052a1', current_setting('motivera.tenant')::uuid, 'Yalnız ayar');
insert into public.role_permissions (tenant_id, role_id, permission_key)
select current_setting('motivera.tenant')::uuid, '70000000-0000-4000-a000-0000000052a1', k from unnest(array['panel.access', 'settings.edit', 'api.manage']) k;
insert into public.role_assignments (tenant_id, user_id, role_id)
values (current_setting('motivera.tenant')::uuid, '00000000-0000-4000-a000-0000000052a3', '70000000-0000-4000-a000-0000000052a1');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a3');
select throws_ok($$select public.create_api_key(current_setting('motivera.tenant')::uuid, 'X', array['employees'])$$, '42501', null, 'no key beyond what the maker sees');
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a0');
select set_config('motivera.key', public.create_api_key(current_setting('motivera.tenant')::uuid, 'Muhasebe', array['employees', 'leave']), true);
select matches(current_setting('motivera.key'), '^mk_[0-9a-f]{64}$', 'the key is returned once');
select throws_ok($$select public.api_read('x', 'employees', null, 10)$$, '42501', null, 'signed-in users cannot read through it');
reset role;
select set_config('motivera.hash', encode(extensions.digest(current_setting('motivera.key'), 'sha256'), 'hex'), true);
set local role service_role;
select is((select jsonb_array_length(public.api_read(current_setting('motivera.hash'), 'employees', null, 100) -> 'data')), 3, 'only this firm''s people');
select ok(not (public.api_read(current_setting('motivera.hash'), 'employees', null, 1) -> 'data' -> 0 ?| array['birth_date', 'mobile_phone', 'custom', 'user_id']), 'work fields only');
select ok(public.api_read(current_setting('motivera.hash'), 'employees', null, 1) ->> 'next' is not null, 'paged');
select throws_ok($$select public.api_read(current_setting('motivera.hash'), 'departments', null, 10)$$, '42501', null, 'outside the scope');
select throws_ok($$select public.api_read('nope', 'employees', null, 10)$$, '28000', null, 'unknown key');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a0');
select lives_ok($$select public.revoke_api_key((select id from public.api_keys(current_setting('motivera.tenant')::uuid)))$$, 'revoked');
set local role service_role;
select throws_ok($$select public.api_read(current_setting('motivera.hash'), 'employees', null, 10)$$, '28000', null, 'a revoked key is dead');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000052a0');
select set_config('motivera.hash', encode(extensions.digest(public.create_api_key(current_setting('motivera.tenant')::uuid, 'B', array['departments', 'leave']), 'sha256'), 'hex'), true);
set local role service_role;
select is(jsonb_typeof(public.api_read(current_setting('motivera.hash'), 'departments', null, 10) -> 'data'), 'array', 'departments are read');
select is(jsonb_typeof(public.api_read(current_setting('motivera.hash'), 'leave', null, 10) -> 'data'), 'array', 'leave is read');

reset role;
select is((select string_agg(action, ',' order by action) from public.audit_log
  where table_name = 'api_keys' and tenant_id = current_setting('motivera.tenant')::uuid),
  'insert,insert,update', 'creating and revoking are audited');

select * from finish();
rollback;
