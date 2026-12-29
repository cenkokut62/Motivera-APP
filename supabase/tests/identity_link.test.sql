-- One identity per person: account link on the card, owner card at signup, leaving ends access.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000ba0', 'id-owner-a@example.invalid', '{"full_name":"Selin Ayşe Koç"}'),
  ('00000000-0000-4000-a000-000000000bb0', 'id-owner-b@example.invalid', '{"full_name":"Tarık"}'),
  ('00000000-0000-4000-a000-000000000bc0', 'id-member-a@example.invalid', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000ba0', 'Koç Gıda A.Ş.', 'id-test-a',
  '+905321119001', 'kocgida.example', false, '51-200', 'food', 'owner', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000bb0', 'Tarık Ticaret', 'id-test-b',
  '+905321119002', 'tarik.example', false, '1-10', 'retail', 'other', null, '2026-12-taslak', false);

-- 1-4: owner card from signup
select results_eq(
  $$select e.first_name, e.last_name, e.employee_no, e.contract_type, e.hire_date = current_date,
      e.hire_date_verified, e.position_id is null and e.organization_id is null, x.mobile_phone,
      (select count(*)::int from public.organizations o where o.tenant_id = t.id)
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.owner_user_id = e.user_id
    join public.employee_personal x on x.employee_id = e.id
    where t.slug = 'id-test-a'$$,
  $$values ('Selin Ayşe', 'Koç', '1', 'indefinite', true, false, true, '+905321119001', 0)$$,
  'signup creates the owner card outside any organization: today unverified, signup phone'
);
select results_eq(
  $$select e.first_name, e.last_name, r.name,
      (select count(*)::int from public.role_permissions rp where rp.role_id = r.id)
        = (select count(*)::int from public.permissions),
      (select count(*)::int from public.roles x where x.tenant_id = t.id)
    from public.employees e join public.tenants t on t.id = e.tenant_id
    join public.role_assignments ra on ra.tenant_id = t.id and ra.user_id = e.user_id
    join public.roles r on r.id = ra.role_id
    where t.slug = 'id-test-b'$$,
  $$values ('Tarık', '-', 'Firma Sahibi', true, 1)$$,
  'one-word name gives a valid card; the owner holds the only role, Firma Sahibi, with every key'
);
select throws_ok(
  $$insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type)
    select e.tenant_id, e.user_id, '2', 'Selin', 'Koç', current_date, 'indefinite'
    from public.employees e join public.tenants t on t.id = e.tenant_id where t.slug = 'id-test-a'$$,
  '23505', null, 'one card per account in a tenant'
);
select throws_ok(
  $$insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type)
    select id, null, '9', 'Can', 'Öz', current_date, 'indefinite' from public.tenants where slug = 'id-test-a'$$,
  '23502', 'Pozisyon zorunludur', 'only the owner card may have no position'
);
select ok(not has_column_privilege('authenticated', 'public.employees', 'user_id', 'INSERT')
  and not has_column_privilege('authenticated', 'public.employees', 'user_id', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.employees', 'hire_date_verified', 'INSERT'),
  'the panel cannot link accounts or insert a verified flag');

-- 6-8: hire date confirmation, as owner A
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ba0","role":"authenticated","aal":"aal1"}', true);
update public.employees set hire_date_verified = true where employee_no = '1';
select ok((select hire_date_verified from public.employees where employee_no = '1'
    and tenant_id = (select id from public.tenants where slug = 'id-test-a')),
  'owner confirms the hire date as it is');
reset role;
update public.employees set hire_date_verified = false
where tenant_id = (select id from public.tenants where slug = 'id-test-a');
set local role authenticated;
update public.employees set hire_date = current_date - 400 where employee_no = '1';
select ok((select hire_date_verified from public.employees where employee_no = '1'
    and tenant_id = (select id from public.tenants where slug = 'id-test-a')),
  'changing the hire date confirms it');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000bb0","role":"authenticated","aal":"aal1"}', true);
update public.employees set hire_date_verified = false
where tenant_id = (select id from public.tenants where slug = 'id-test-a');
reset role;
select ok((select hire_date_verified from public.employees e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'id-test-a'), 'another tenant cannot touch the card');

-- 9-12: leaving ends access (member linked by the service path), never for the owner
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000bc0' from public.tenants where slug = 'id-test-a';
insert into public.role_assignments (tenant_id, user_id, role_id)
select r.tenant_id, '00000000-0000-4000-a000-000000000bc0', r.id
from public.roles r join public.tenants t on t.id = r.tenant_id where t.slug = 'id-test-a' and r.name = 'Firma Sahibi';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'id-test-a';
insert into public.departments (organization_id, name)
select o.id, 'Satış' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug = 'id-test-a';
insert into public.positions (department_id, name)
select d.id, 'Satış Uzmanı' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug = 'id-test-a';
select public.create_employee(
  jsonb_build_object('position_id', p.id, 'employee_no', '2', 'first_name', 'Can', 'last_name', 'Öz',
    'hire_date', '2024-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119003"}'::jsonb)
from public.positions p join public.tenants t on t.id = p.tenant_id where t.slug = 'id-test-a';
update public.employees set user_id = '00000000-0000-4000-a000-000000000bc0' where employee_no = '2';
-- From here the database itself writes: no signed-in user is left over.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03'
where employee_no = '2';
select ok(not exists (select 1 from public.tenant_members where user_id = '00000000-0000-4000-a000-000000000bc0'),
  'leaving removes the membership');
select ok(not exists (select 1 from public.role_assignments where user_id = '00000000-0000-4000-a000-000000000bc0'),
  'leaving removes the roles');
select is((select user_id from public.employees where employee_no = '2'
    and tenant_id = (select id from public.tenants where slug = 'id-test-a')),
  '00000000-0000-4000-a000-000000000bc0'::uuid, 'the card keeps its account link as history');
select throws_ok(
  $$update public.employees set status = 'left', leave_date = current_date, leave_reason = '03'
    where employee_no = '1' and tenant_id = (select id from public.tenants where slug = 'id-test-a')$$,
  'P0001', null, 'the owner cannot be marked as left'
);

-- 13-15: account deletion, migration helper idempotence, other tenants
delete from auth.users where id = '00000000-0000-4000-a000-000000000bc0';
select is((select user_id from public.employees where employee_no = '2'
    and tenant_id = (select id from public.tenants where slug = 'id-test-a')), null::uuid,
  'deleting the account keeps the card');
select is((select count(*)::int from public.employees e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'id-test-a' and e.user_id = t.owner_user_id), 1, 'exactly one owner card');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000bb0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.employees), 1, 'owner B sees only their own card');
reset role;

select * from finish();
rollback;
